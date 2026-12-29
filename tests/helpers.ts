import { cpSync, mkdtempSync, rmSync } from 'node:fs';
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
    environments: ['qa'],
    valuesScript: '',
    approvedOrigins: ['http://qa.example'],
    maxBrowsers: 2,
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
  list: () => Promise<Catalogue>,
  project = copyProject(),
  dataFolder = newFolder(),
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
      launcherUrls: { qa: 'http://qa.example/start' },
      playerId: '123456',
      currency: 'GBP',
      jurisdiction: 'GB',
      balanceSymbol: '£',
    }),
    browser: chromium,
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
