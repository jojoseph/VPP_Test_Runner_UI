// The file that QAs send each other with their new and changed test scripts, and how it is merged.
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify, isDeepStrictEqual } from 'node:util';
import type { Project } from './project.ts';
import { isSafePath } from './script-zip.ts';
import type { SuiteContent } from './suite-file.ts';
import { UserError } from './suites.ts';

export const changesFileType = 'test-runner-changes';

export interface ChangedFile {
  path: string;
  content: string;
  /** The file before the change. Missing for a new file, or if the older version is not known. */
  base?: string;
}

export interface ChangesFile {
  type: typeof changesFileType;
  version: 1;
  project: string;
  created: string;
  files: ChangedFile[];
  /** In the format of a suite file. */
  suites: { name: string; tests: { ids: string[] }; settings: SuiteContent['settings'] }[];
}

/** What adding a file does here. "clash": both QAs changed the same lines. */
export type FileState = 'same' | 'new' | 'update' | 'merged' | 'clash';

export interface PlannedFile {
  path: string;
  state: FileState;
  /** What to write. Missing when nothing changes, or when the user must choose. */
  content?: string;
  theirs: string;
}

/** Git may give a PC other line ends. They are not a change. */
export const readText = (file: string): string | undefined =>
  existsSync(file) ? readFileSync(file, 'utf8').replaceAll('\r\n', '\n') : undefined;

export const isShared = (project: Project, name: string): boolean =>
  isSafePath(name) && project.share.some((folder) => name.startsWith(folder));

/** Every file in the shared folders, by its path in the project. */
export function listShared(project: Project): string[] {
  return project.share.flatMap((folder) => {
    const start = path.join(project.folder, folder);
    if (!existsSync(start)) return [];
    return readdirSync(start, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) =>
        path
          .relative(project.folder, path.join(entry.parentPath, entry.name))
          .replaceAll('\\', '/'),
      )
      .filter((name) => isShared(project, name));
  });
}

/** A real launch token or session. Made-up ones in tests have only zeros. */
const secret =
  /\beyJ[\w-]{20,}|(?:launchToken|sessionid)=(?!0{8}-)(?:[0-9a-f]{8}-[0-9a-f]{4}-|[\w-]{24,})/i;

export function refuseSecrets(files: ChangedFile[]): void {
  const found = files.find(({ content }) => secret.test(content));
  if (found) {
    throw new UserError(
      `${found.path} holds a launch token or session. Remove it, then try again.`,
    );
  }
}

export function readChangesFile(project: Project, projectName: string, text: string): ChangesFile {
  let file: Partial<ChangesFile>;
  try {
    file = Object(JSON.parse(text)) as Partial<ChangesFile>;
  } catch {
    file = {};
  }
  if (file.type !== changesFileType) {
    throw new UserError('This file does not hold test changes. Import suite files on My suites.');
  }
  if (file.version !== 1) throw new UserError('This file needs a newer version of the app.');
  if (file.project !== projectName) {
    throw new UserError('This file belongs to another automation project.');
  }
  const { files, suites, created } = file;
  const isText = (value: unknown) => typeof value === 'string';
  const valid =
    Array.isArray(files) &&
    Array.isArray(suites) &&
    files.length + suites.length > 0 &&
    files.length <= 2000 &&
    isText(created) &&
    !Number.isNaN(Date.parse(created!)) &&
    files.every(
      (item) =>
        isText(item?.path) &&
        isText(item.content) &&
        (item.base === undefined || isText(item.base)) &&
        isShared(project, item.path),
    ) &&
    new Set(files.map((item) => item.path.toLowerCase())).size === files.length;
  if (!valid) throw new UserError('This file is damaged, or holds files that must not be shared.');
  return file as ChangesFile;
}

/** Compares each file with the one on this PC. Nothing is written. */
export function planChanges(folder: string, files: ChangedFile[]): Promise<PlannedFile[]> {
  return Promise.all(
    files.map(async ({ path: name, content: theirs, base }): Promise<PlannedFile> => {
      const mine = readText(path.join(folder, name));
      const plan = (state: FileState, content?: string) => ({ path: name, state, content, theirs });
      if (mine === undefined) return plan('new', theirs);
      if (mine === theirs || theirs === base) return plan('same');
      if (mine === base) return plan('update', theirs);
      const merged = base === undefined ? undefined : await merge(name, mine, base, theirs);
      if (merged === mine) return plan('same');
      return merged === undefined ? plan('clash') : plan('merged', merged);
    }),
  );
}

/** Joins the changes of two QAs. Returns nothing if they changed the same lines. */
async function merge(
  name: string,
  mine: string,
  base: string,
  theirs: string,
): Promise<string | undefined> {
  const folder = mkdtempSync(path.join(tmpdir(), 'merge-'));
  try {
    const files = Object.entries({ mine, base, theirs }).map(([key, text]) => {
      writeFileSync(path.join(folder, key), text);
      return key;
    });
    const { stdout } = await promisify(execFile)('git', ['merge-file', '-p', ...files], {
      cwd: folder,
      maxBuffer: 50 * 1024 * 1024,
      windowsHide: true,
    });
    if (!name.endsWith('.json')) return stdout;
    JSON.parse(stdout); // Lines can fit together and still not be JSON.
    return stdout;
  } catch {
    // The same lines were changed, or Git is not on this PC.
    return name.endsWith('.json') ? mergeJsonText(mine, base, theirs) : undefined;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function mergeJsonText(mine: string, base: string, theirs: string): string | undefined {
  try {
    const [a, b, c] = [mine, base, theirs].map((text) => JSON.parse(text) as unknown);
    return `${JSON.stringify(mergeJson(a, b, c), null, 2)}\n`;
  } catch {
    return undefined;
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Two QAs often add a line at the same place in a list. Both are kept. */
export function mergeJson(mine: unknown, base: unknown, theirs: unknown): unknown {
  if (isDeepStrictEqual(mine, theirs) || isDeepStrictEqual(theirs, base)) return mine;
  if (isDeepStrictEqual(mine, base)) return theirs;
  if (isObject(mine) && isObject(theirs)) {
    const old = isObject(base) ? base : {};
    const keys = new Set([...Object.keys(mine), ...Object.keys(theirs)]);
    return Object.fromEntries(
      [...keys]
        .map((key) => [key, mergeJson(mine[key], old[key], theirs[key])] as const)
        .filter(([, value]) => value !== undefined),
    );
  }
  if (Array.isArray(mine) && Array.isArray(theirs) && Array.isArray(base)) {
    const has = (list: unknown[], item: unknown) =>
      list.some((other) => isDeepStrictEqual(other, item));
    const onlyAdded = base.every((item) => has(mine, item) && has(theirs, item));
    if (onlyAdded) return [...mine, ...theirs.filter((item) => !has(mine, item))];
  }
  throw new Error('Both sides changed the same value.');
}
