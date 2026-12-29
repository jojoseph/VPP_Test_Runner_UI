import { execFile } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
} from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import type { Catalogue } from './catalogue.ts';
import { playwrightCli, type Project } from './project.ts';
import { placesFor, recoverScripts } from './recover.ts';
import { redact } from './redact.ts';
import { lock } from './runner.ts';
import {
  readScriptZip,
  versionFile,
  writeFiles,
  type ScriptVersion,
  type ScriptZip,
} from './script-zip.ts';
import { UserError } from './suites.ts';

export interface ScriptInfo {
  version?: ScriptVersion;
  /** Git folders are updated from Git, and other folders from a zip. */
  source: 'git' | 'zip';
  branch?: string;
  /** Someone changed the scripts on this PC and has not committed them. */
  edited: boolean;
}

export interface UpdateState {
  /** What is happening now. Empty when no update is running. */
  step: string;
  result?: { ok: boolean; message: string };
}

export interface UpdaterOptions {
  project: Project;
  dataFolder: string;
  /** Lists the tests of a copy of the project, to prove that the copy works. */
  list: (project: Project) => Promise<Catalogue>;
  install?: (folder: string) => Promise<void>;
  onChange: () => void;
  /** Called before files are replaced, so nothing keeps them open. */
  pause: () => void;
  resume: () => Promise<void>;
}

const run = promisify(execFile);

/** Going back to the old version failed too. The work folder is still needed for the repair. */
class HalfwayError extends Error {}

async function undo(action: () => Promise<void>): Promise<void> {
  try {
    await action();
  } catch {
    throw new HalfwayError(
      'The update stopped halfway. Close programs that use the scripts, then restart the app to repair them.',
    );
  }
}

/**
 * Replaces the test scripts with a newer version.
 * The new version is prepared and checked in a work folder next to the project. The project
 * itself changes only after that, so a failed update leaves the old scripts working.
 */
export class Updater {
  info: ScriptInfo = { source: 'zip', edited: false };
  state: UpdateState = { step: '' };

  private readonly options: UpdaterOptions;
  private readonly folder: string;
  private readonly work: string;
  private readonly staged: string;
  private readonly oldPackages: string;
  private readonly previous: string;
  private running?: Promise<void>;

  constructor(options: UpdaterOptions) {
    this.options = options;
    this.folder = options.project.folder;
    ({
      work: this.work,
      staged: this.staged,
      oldPackages: this.oldPackages,
      previous: this.previous,
    } = placesFor(this.folder));
  }

  async readInfo(): Promise<void> {
    if (!existsSync(path.join(this.folder, '.git'))) {
      const file = path.join(this.folder, versionFile);
      const version = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
      this.info = { source: 'zip', version, edited: false };
      return;
    }
    try {
      const [log, branch, changes] = await Promise.all([
        this.git('log', '-1', '--format=%h %cI'),
        this.git('branch', '--show-current'),
        this.git('status', '--porcelain', '--untracked-files=no'),
      ]);
      const [id, date] = log.split(' ');
      this.info = { source: 'git', version: { id, date }, branch, edited: !!changes };
    } catch {
      // Git may be missing. The update button explains the problem when it is used.
      this.info = { source: 'git', edited: false };
    }
  }

  /** A zip of the committed scripts. Git leaves out .env, results and packages. */
  async createZip(): Promise<{ name: string; content: Buffer }> {
    await this.readInfo();
    const { version, source } = this.info;
    if (source !== 'git' || !version) {
      throw new UserError('Only a PC that gets its scripts from Git can create the zip.');
    }
    const content = await this.archive('HEAD', version);
    // Checks the zip in the same way as the receiver, so a bad one is never sent.
    await readScriptZip(content, this.projectName());
    return { name: `${this.options.project.name}-scripts-${version.id}`, content };
  }

  async checkZip(content: Buffer): Promise<{ version: ScriptVersion; older: boolean }> {
    this.requireZipFolder();
    const { version } = await readScriptZip(content, this.projectName());
    await this.readInfo();
    const mine = this.info.version;
    return { version, older: !!mine && Date.parse(version.date) < Date.parse(mine.date) };
  }

  /** Both return when the update has been accepted, not when it ends. */
  updateFromGit(): void {
    if (this.info.source !== 'git') throw new UserError('These scripts did not come from Git.');
    this.begin(() => this.fromGit());
  }

  async updateFromZip(content: Buffer): Promise<void> {
    this.requireZipFolder();
    const zip = await readScriptZip(content, this.projectName());
    this.begin(() => this.fromZip(zip));
  }

  /** Waits for an update in progress, because stopping halfway is not safe. */
  async close(): Promise<void> {
    await this.running;
  }

  private begin(update: () => Promise<string>): void {
    if (this.state.step) throw new UserError('An update is already in progress.');
    this.step('Starting');
    this.running = this.finish(update);
  }

  private async finish(update: () => Promise<string>): Promise<void> {
    let release: (() => void) | undefined;
    let halfway = false;
    let result: UpdateState['result'];
    try {
      release = lock(path.join(this.options.dataFolder, 'run.lock'));
      recoverScripts(this.folder);
      this.clean();
      result = { ok: true, message: await update() };
    } catch (error) {
      const reason = redact((error as Error).message).trim();
      halfway = error instanceof HalfwayError;
      const ending = halfway ? '' : ' Your scripts were not changed.';
      result = { ok: false, message: reason + ending };
    }
    try {
      if (!halfway) this.clean();
      await this.readInfo();
    } catch {
      // Left-over files are removed at the next update.
    }
    release?.();
    this.state = { step: '', result };
    this.options.onChange();
  }

  private step(step: string): void {
    this.state = { step };
    this.options.onChange();
  }

  private async fromGit(): Promise<string> {
    this.step('Getting the latest scripts');
    await this.readInfo();
    if (this.info.edited) {
      throw new UserError(
        'Someone has changed the scripts on this PC. Commit or undo those changes first.',
      );
    }
    const target = await this.git('rev-parse', '--abbrev-ref', '@{upstream}').catch(() => {
      throw new UserError('Git is missing, or this folder is not connected to a shared branch.');
    });
    await this.git('fetch', '--quiet').catch(() => {
      throw new UserError('Git could not be reached. Check your network and your Git access.');
    });
    const [mine, latest] = [
      await this.git('rev-parse', 'HEAD'),
      await this.git('rev-parse', '@{upstream}'),
    ];
    const base = await this.git('merge-base', mine, latest);
    if (base === latest) return 'You already have the latest scripts.';
    if (base !== mine) {
      throw new UserError(
        `This PC has commits that are not in ${target}. Merge them with Git first.`,
      );
    }

    const [id, date] = (await this.git('log', '-1', '--format=%h %cI', latest)).split(' ');
    const content = await this.archive(latest, { id, date });
    const zip = await readScriptZip(content, this.projectName());
    const { changes, newPackages } = await this.prepare(zip);

    this.step('Switching to the new version');
    this.options.pause();
    try {
      if (newPackages) await this.swapPackages();
      try {
        await this.git('merge', '--ff-only', '--quiet', latest);
      } catch (error) {
        if (newPackages) await undo(() => this.restorePackages());
        throw error;
      }
      await this.registerBrowser(newPackages);
    } finally {
      await this.options.resume().catch(() => {});
    }
    return `Updated to ${id}. ${changes}`;
  }

  private async fromZip(zip: ScriptZip): Promise<string> {
    this.step('Unpacking the scripts');
    const { changes, newPackages } = await this.prepare(zip);

    this.step('Switching to the new version');
    this.options.pause();
    try {
      await this.swapFolder(newPackages);
      await this.registerBrowser(newPackages);
    } finally {
      await this.options.resume().catch(() => {});
    }
    return `Updated to ${zip.version.id}. ${changes}`;
  }

  /** Builds the new version in the work folder and proves that its tests can be listed. */
  private async prepare(zip: ScriptZip): Promise<{ changes: string; newPackages: boolean }> {
    const { project, list } = this.options;
    mkdirSync(this.staged, { recursive: true });
    writeFiles(zip.files, this.staged);
    const env = path.join(this.folder, '.env');
    if (existsSync(env)) copyFileSync(env, path.join(this.staged, '.env'));

    const packages = path.join(this.folder, 'node_modules');
    const lockFile = path.join(this.folder, 'package-lock.json');
    const text = (content: Buffer) => content.toString('utf8').replaceAll('\r\n', '\n');
    const newPackages =
      !existsSync(packages) ||
      text(readFileSync(lockFile)) !== text(zip.files.get('package-lock.json')!);
    if (newPackages) {
      this.step('Installing packages, which can take a few minutes');
      await (this.options.install ?? installPackages)(this.staged);
    } else {
      symlinkSync(packages, path.join(this.staged, 'node_modules'), 'junction');
    }

    this.step('Checking the new tests');
    const before = await list(project).catch((): Catalogue => ({ tests: [], problems: [] }));
    const after = await list({ ...project, folder: this.staged });
    if (!after.tests.length) throw new UserError('The new scripts have no tests.');
    const [old, next] = [before, after].map(({ tests }) => new Set(tests.map((test) => test.id)));
    const added = next.difference(old).size;
    const removed = old.difference(next).size;
    return { changes: `${added} new and ${removed} removed tests.`, newPackages };
  }

  private async swapPackages(): Promise<void> {
    const packages = path.join(this.folder, 'node_modules');
    if (existsSync(packages)) await move(packages, this.oldPackages);
    try {
      await move(path.join(this.staged, 'node_modules'), packages);
    } catch (error) {
      await undo(async () => {
        if (existsSync(this.oldPackages)) await move(this.oldPackages, packages);
      });
      throw error;
    }
  }

  private async restorePackages(): Promise<void> {
    const packages = path.join(this.folder, 'node_modules');
    await move(packages, path.join(this.staged, 'node_modules'));
    if (existsSync(this.oldPackages)) await move(this.oldPackages, packages);
  }

  /** Puts the new folder in place and keeps the old one, in case someone had edited it. */
  private async swapFolder(newPackages: boolean): Promise<void> {
    const staged = path.join(this.staged, 'node_modules');
    const kept = path.join(this.previous, 'node_modules');
    if (!newPackages) unlinkSync(staged);
    removeFolder(this.previous);
    await move(this.folder, this.previous);
    try {
      if (!newPackages) await move(kept, staged);
      await move(this.staged, this.folder);
    } catch (error) {
      await undo(async () => {
        if (!newPackages && existsSync(staged)) await move(staged, kept);
        await move(this.previous, this.folder);
      });
      throw error;
    }
    if (newPackages) {
      try {
        removeFolder(kept);
      } catch {
        // Only disk space is lost.
      }
    }
  }

  /** Playwright notes which folder uses a browser. The browser is already downloaded. */
  private async registerBrowser(newPackages: boolean): Promise<void> {
    if (newPackages && !this.options.install) {
      await installBrowser(this.folder).catch(() => {});
    }
  }

  private clean(): void {
    removeFolder(this.work);
  }

  private requireZipFolder(): void {
    if (existsSync(path.join(this.folder, '.git'))) {
      throw new UserError('This PC gets its scripts from Git. Use "Get latest scripts" instead.');
    }
  }

  private projectName(): string {
    return JSON.parse(readFileSync(path.join(this.folder, 'package.json'), 'utf8')).name;
  }

  private async git(...args: string[]): Promise<string> {
    const { stdout } = await run('git', args, {
      cwd: this.folder,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      timeout: 3 * 60_000,
      windowsHide: true,
    });
    return stdout.trim();
  }

  private async archive(commit: string, version: ScriptVersion): Promise<Buffer> {
    const note = `--add-virtual-file=${versionFile}:${JSON.stringify(version)}`;
    const { stdout } = await run('git', ['archive', '--format=zip', note, commit], {
      cwd: this.folder,
      encoding: 'buffer',
      maxBuffer: 100 * 1024 * 1024,
      windowsHide: true,
    });
    return stdout;
  }
}

/** Removes a folder. A link to the packages is removed first, never what it points to. */
function removeFolder(folder: string): void {
  for (const link of [
    folder,
    path.join(folder, 'node_modules'),
    path.join(folder, 'new', 'node_modules'),
  ]) {
    if (lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync(link);
  }
  rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

/** Virus scanners and editors can hold a folder for a moment, so this tries for a while. */
async function move(from: string, to: string): Promise<void> {
  for (let tries = 1; ; tries++) {
    try {
      return renameSync(from, to);
    } catch {
      if (tries === 20) {
        throw new UserError(
          `${path.basename(from)} is in use. Close editors and PowerShell windows that use the scripts, then try again.`,
        );
      }
      await sleep(250);
    }
  }
}

async function installPackages(folder: string): Promise<void> {
  const npm = path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
  try {
    await run(process.execPath, [npm, 'ci', '--no-audit', '--no-fund'], {
      cwd: folder,
      maxBuffer: 20 * 1024 * 1024,
      windowsHide: true,
    });
    await installBrowser(folder);
  } catch {
    throw new UserError('The packages could not be installed. Check your internet access.');
  }
}

async function installBrowser(folder: string): Promise<void> {
  const cli = playwrightCli({ folder } as Project);
  await run(process.execPath, [cli, 'install', 'chromium'], { cwd: folder, windowsHide: true });
}
