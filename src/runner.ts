import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listTests, type Catalogue } from './catalogue.ts';
import { playwrightCli, type Project } from './project.ts';
import { redact } from './redact.ts';
import { newDetails, newReports } from './result-store.ts';
import type { RunEvent } from './reporter.ts';
import { summarise, type RunResult } from './results.ts';
import { buildEnv, runOptions } from './settings.ts';
import { languagesOf, type Settings } from './settings-rules.ts';

export interface RunRequest {
  project: Project;
  catalogue: Catalogue;
  ids: string[];
  settings: Settings;
  /** Folder for this app's own files. */
  dataFolder: string;
  onEvent?: (event: RunEvent) => void;
  /** Aborting stops the run and every process it started. */
  signal?: AbortSignal;
}

export async function runTests(request: RunRequest): Promise<RunResult> {
  const { project, catalogue, settings, dataFolder, signal } = request;
  const ids = [...new Set(request.ids)];
  if (!ids.length) throw new Error('Select at least one test.');
  const known = new Map(catalogue.tests.map((test) => [test.id, test]));
  requireAll(ids, known, 'These tests are not in the scripts on this PC');

  const options = runOptions(project, settings);
  const env = buildEnv(project, settings);

  mkdirSync(dataFolder, { recursive: true });
  const release = lock(path.join(dataFolder, 'run.lock'));
  const listFile = path.join(dataFolder, 'selected-tests.txt');
  const detailsFolder = path.resolve(dataFolder, newDetails);
  const eventsFile = path.join(dataFolder, 'events.jsonl');
  const reportsFolder = path.resolve(dataFolder, newReports);
  // Pictures and videos while the tests run. The reports get their own copies. In the scripts'
  // own folder, another run on this PC would delete them.
  const filesFolder = path.resolve(dataFolder, 'run-files');
  try {
    writeFileSync(listFile, ids.map((id) => known.get(id)!.listLine).join('\n') + '\n');
    writeFileSync(eventsFile, '');
    rmSync(detailsFolder, { recursive: true, force: true });
    mkdirSync(detailsFolder);
    rmSync(reportsFolder, { recursive: true, force: true, maxRetries: 3 });

    // Playwright silently skips a listed test that it cannot find, so ask it first.
    const found = await listTests(project, { ...env, LANGUAGES: '' }, listFile);
    requireAll(ids, new Map(found.tests.map((test) => [test.id, test])), 'Playwright cannot find');
    if (found.tests.length !== ids.length) throw new Error('Playwright found tests not selected.');

    const startedAt = new Date();
    const { code, output, stopped } = await start(request, options, env, listFile, eventsFile);
    const summary = summarise(ids, readEvents(eventsFile), languagesOf(settings));
    const complete = summary.counts['not run'] === 0;
    if (!stopped && !complete && !summary.errors.length) {
      summary.errors.push(redact(output).trim() || `Playwright stopped with code ${code}.`);
    }
    const result: RunResult = {
      state: stopped ? 'stopped' : complete && !summary.errors.length ? 'finished' : 'error',
      startedAt: startedAt.toISOString(),
      seconds: (Date.now() - startedAt.getTime()) / 1000,
      ...summary,
    };
    return result;
  } finally {
    rmSync(listFile, { force: true });
    rmSync(eventsFile, { force: true });
    try {
      rmSync(filesFolder, { recursive: true, force: true, maxRetries: 5 });
    } catch {
      // A browser that is still closing can hold a file. The next run clears the folder.
    }
    release();
  }

  function start(
    { onEvent }: RunRequest,
    runArgs: string[],
    runEnv: NodeJS.ProcessEnv,
    list: string,
    events: string,
  ): Promise<{ code: number | null; output: string; stopped: boolean }> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return resolve({ code: null, output: '', stopped: true });
      const child = spawn(
        process.execPath,
        [playwrightCli(project), 'test', '--test-list', list, '--output', filesFolder, ...runArgs],
        {
          cwd: project.folder,
          env: {
            ...runEnv,
            PW_TEST_REPORTER: fileURLToPath(new URL('./reporter.ts', import.meta.url)),
            TEST_RUNNER_EVENTS: events,
            TEST_RUNNER_DETAILS: detailsFolder,
            PLAYWRIGHT_HTML_OUTPUT_DIR: path.join(reportsFolder, 'html'),
            ALLURE_RESULTS_DIR: path.join(reportsFolder, 'allure-results'),
          },
          stdio: ['ignore', 'pipe', 'pipe'],
          detached: process.platform !== 'win32',
          windowsHide: true,
        },
      );
      let output = '';
      const keep = (data: Buffer) => (output = (output + data).slice(-4000));
      child.stdout.on('data', keep);
      child.stderr.on('data', keep);

      let sent = 0;
      const report = () => {
        const all = readEvents(events);
        for (const event of all.slice(sent)) onEvent?.(event);
        sent = all.length;
      };
      const timer = setInterval(report, 250);
      let stopped = false;
      const stop = () => {
        stopped = true;
        stopTree(child.pid!);
      };
      signal?.addEventListener('abort', stop, { once: true });
      const clean = () => {
        clearInterval(timer);
        signal?.removeEventListener('abort', stop);
      };
      child.once('error', (error) => {
        clean();
        reject(error);
      });
      child.once('close', (code) => {
        clean();
        report();
        resolve({ code, output, stopped });
      });
    });
  }
}

function requireAll(ids: string[], known: Map<string, unknown>, message: string): void {
  const missing = ids.filter((id) => !known.has(id));
  if (missing.length) throw new Error(`${message}: ${missing.slice(0, 10).join(', ')}`);
}

/** Reads complete lines only, because Playwright may still be writing the last one. */
function readEvents(file: string): RunEvent[] {
  const text = readFileSync(file, 'utf8');
  const complete = text.slice(0, text.lastIndexOf('\n') + 1);
  return complete
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as RunEvent);
}

/** Ends the process that was started here and its children, including browsers. */
function stopTree(pid: number): void {
  if (process.platform === 'win32') {
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {});
  } else {
    process.kill(-pid, 'SIGKILL');
  }
}

/** Allows one run at a time. A lock left by a closed app is replaced. */
export function lock(file: string): () => void {
  if (existsSync(file) && !isRunning(Number(readFileSync(file, 'utf8')))) rmSync(file);
  try {
    writeFileSync(file, String(process.pid), { flag: 'wx' });
  } catch {
    throw new Error('A test run is already in progress on this PC.');
  }
  return () => rmSync(file, { force: true });
}

function isRunning(pid: number): boolean {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}
