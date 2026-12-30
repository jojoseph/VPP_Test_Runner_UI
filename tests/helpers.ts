import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { chromium } from '@playwright/test';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildCatalogue, type Catalogue } from '../src/catalogue.ts';
import type { Project } from '../src/project.ts';
import { startServer } from '../src/server.ts';

export const newFolder = () => mkdtempSync(path.join(tmpdir(), 'runner-'));

/** A copy of the sample project, so tests can change its files. */
export function copyProject(): Project {
  const folder = newFolder();
  cpSync(path.join(import.meta.dirname, 'fixture'), folder, { recursive: true });
  return {
    name: 'Sample',
    folder,
    exclude: ['framework/'],
    defaultEnvironment: 'qa',
    environments: ['qa', 'dev'],
    languages: [
      { code: 'en-GB', name: 'English (UK)' },
      { code: 'es-ES', name: 'Spanish (Spain)' },
      { code: 'el-GR', name: 'Greek' },
    ],
    valuesScript: '',
    approvedOrigins: ['http://qa.example', 'http://dev.example'],
    maxBrowsers: 2,
    maxTabs: 3,
    gameDomains: ['example'],
    pipelineUrl: 'https://github.example/actions',
    share: ['specs/'],
    watch: ['specs'],
  };
}

/** Sample tests in areas of 50. */
export function sampleCatalogue(count: number): Catalogue {
  const suites = [];
  for (let start = 0; start < count; start += 50) {
    const file = `area-${start / 50 + 1}.spec.ts`;
    const specs = Array.from({ length: Math.min(50, count - start) }, (_, index) => ({
      title: `CASE_${String(start + index + 1).padStart(3, '0')}: sample check ${index + 1}`,
      file,
      tags: index ? ['AC-01'] : ['positive', 'AC-01'],
    }));
    suites.push({ title: file, specs });
  }
  return buildCatalogue(suites, []);
}

export async function openApp(
  list: (project: Project) => Promise<Catalogue>,
  project = copyProject(),
  dataFolder = newFolder(),
  install?: (folder: string) => Promise<void>,
) {
  const app = await startServer({
    project,
    dataFolder,
    webFolder: path.join(import.meta.dirname, '../dist'),
    port: 0,
    list,
    readValues: async () => ({
      environment: 'qa',
      launcherUrl: 'http://qa.example/start',
      launcherUrls: { qa: 'http://qa.example/start', dev: 'http://dev.example/start' },
      walletUrl: 'http://qa.example/wallet',
      walletUrls: { qa: 'http://qa.example/wallet', dev: 'http://dev.example/wallet' },
      singlePlayerId: 'JoBet123',
      singleCurrency: 'USD',
      singleCountry: 'US',
      singleGameId: 'VPP_Generic',
      singleOperatorId: '177',
      singleDevice: 'desktop',
      singleMinStake: '0.01',
      singleMaxStake: '100.00',
      singleDefaultStake: '0.10',
      modules: { 'Sample area': 'Checks the sample.' },
      playerId: '123456',
      currency: 'GBP',
      jurisdiction: 'GB',
      balanceSymbol: '£',
    }),
    browser: () => chromium,
    // Tests borrow this project's packages instead of downloading them.
    install,
  });
  const address = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  const close = async () => {
    await app.close();
    rmSync(project.folder, { recursive: true, force: true });
  };
  return { address, project, dataFolder, close };
}

export async function until(check: () => unknown, message: string): Promise<void> {
  for (let tries = 0; tries < 100; tries++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Waited too long: ${message}`);
}

export const git = (folder: string, ...args: string[]) =>
  execFileSync(
    'git',
    [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'core.autocrlf=false',
      ...args,
    ],
    { cwd: folder, stdio: ['ignore', 'pipe', 'ignore'] },
  )
    .toString()
    .trim();

/** Links this project's packages into another folder. */
export function packagesInto(folder: string): void {
  const packages = path.join(import.meta.dirname, '../node_modules');
  symlinkSync(packages, path.join(folder, 'node_modules'), 'junction');
}

/** A shared repository, and a project on this PC that was cloned from it. */
export function sharedProject(): { shared: string; project: Project } {
  const { folder: shared, ...rest } = copyProject();
  writeFileSync(path.join(shared, 'package-lock.json'), '{}');
  writeFileSync(path.join(shared, '.gitignore'), 'node_modules\n.env\n');
  git(shared, 'init', '-q', '-b', 'main');
  git(shared, 'add', '.');
  git(shared, 'commit', '-qm', 'first');
  const folder = path.join(newFolder(), 'scripts');
  git(shared, 'clone', '-q', shared, folder);
  packagesInto(folder);
  return { shared, project: { ...rest, folder } };
}

/** Adds one test to the shared repository. */
export function newScript(shared: string, id: string): void {
  const code = `import { test } from '@playwright/test';\ntest('${id}: added later', () => {});\n`;
  writeFileSync(path.join(shared, `specs/${id}.spec.ts`), code);
  git(shared, 'add', '.');
  git(shared, 'commit', '-qm', id);
}
