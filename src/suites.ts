import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Project } from './project.ts';
import { checkSettings } from './settings.ts';
import { suiteFileType, type SuiteContent } from './suite-file.ts';

export interface SavedSuite extends SuiteContent {
  id: string;
}

/** A problem that the user can fix. Its message is shown on the screen. */
export class UserError extends Error {}

/** Checks a suite from a user or a file, and returns only the fields that are known. */
export function checkSuite(project: Project, value: unknown): SuiteContent {
  const { name, ids, settings = {} } = (value ?? {}) as Record<string, unknown>;
  const cleanName = typeof name === 'string' ? name.trim() : '';
  if (!cleanName) throw new UserError('Enter a name for the suite.');
  if (cleanName.length > 60 || /\p{Cc}/u.test(cleanName)) {
    throw new UserError('Use a suite name of 60 characters or fewer.');
  }
  if (!Array.isArray(ids) || !ids.length) throw new UserError('Select at least one test.');
  if (ids.length > 20_000 || !ids.every((id) => /^[A-Z]+_\d{3,9}$/.test(String(id)))) {
    throw new UserError(`The tests in ${cleanName} are damaged.`);
  }
  try {
    checkSettings(project, settings);
  } catch (error) {
    throw new UserError(`${cleanName}: ${(error as Error).message}`);
  }
  return { name: cleanName, ids: [...new Set(ids as string[])], settings };
}

/** Reads a file from another QA. One problem refuses the whole file. */
export function readSuiteFile(project: Project, text: string): SuiteContent[] {
  let file: { type?: unknown; version?: unknown; suites?: unknown };
  try {
    file = JSON.parse(text) ?? {};
  } catch {
    file = {};
  }
  if (file.type !== suiteFileType) throw new UserError('This is not a suite file.');
  if (file.version !== 1) throw new UserError('This file needs a newer version of the app.');
  if (!Array.isArray(file.suites) || !file.suites.length || file.suites.length > 500) {
    throw new UserError('This file has no suites that can be used.');
  }
  const suites = file.suites.map((suite) =>
    checkSuite(project, { name: suite?.name, ids: suite?.tests?.ids, settings: suite?.settings }),
  );
  if (new Set(suites.map((suite) => key(suite.name))).size !== suites.length) {
    throw new UserError('Two suites in this file have the same name.');
  }
  return suites;
}

const key = (name: string) => name.toLowerCase();

export class SuiteStore {
  private suites: SavedSuite[];
  private readonly file: string;
  private readonly project: Project;

  constructor(project: Project, dataFolder: string) {
    this.project = project;
    this.file = path.join(dataFolder, 'suites.json');
    mkdirSync(dataFolder, { recursive: true });
    this.suites = existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')) : [];
  }

  all(): SavedSuite[] {
    return this.suites;
  }

  find(id: string): SavedSuite {
    const suite = this.suites.find((item) => item.id === id);
    if (!suite) throw new UserError('This suite no longer exists.');
    return suite;
  }

  named(name: string): SavedSuite | undefined {
    return this.suites.find((suite) => key(suite.name) === key(name));
  }

  add(value: unknown): SavedSuite {
    const suite = { id: randomUUID(), ...checkSuite(this.project, value) };
    this.requireFreeName(suite);
    this.save([...this.suites, suite]);
    return suite;
  }

  update(id: string, changes: unknown): SavedSuite {
    const suite = { id, ...checkSuite(this.project, { ...this.find(id), ...(changes as object) }) };
    this.requireFreeName(suite);
    this.save(this.suites.map((item) => (item.id === id ? suite : item)));
    return suite;
  }

  remove(id: string): void {
    this.find(id);
    this.save(this.suites.filter((suite) => suite.id !== id));
  }

  import(contents: SuiteContent[], clash: 'both' | 'replace'): void {
    const next = [...this.suites];
    for (const content of contents) {
      const index = next.findIndex((suite) => key(suite.name) === key(content.name));
      if (index >= 0 && clash === 'replace') {
        next[index] = { id: next[index].id, ...content };
      } else {
        const taken = new Set(
          [...next, ...contents.filter((c) => c !== content)].map((s) => key(s.name)),
        );
        next.push({
          id: randomUUID(),
          ...content,
          name: freeName(content.name, taken, index >= 0),
        });
      }
    }
    this.save(next);
  }

  private requireFreeName(suite: SavedSuite): void {
    const other = this.named(suite.name);
    if (other && other.id !== suite.id) {
      throw new UserError('Another suite already has this name.');
    }
  }

  /** Writes a new file first, so a crash cannot leave half a file. */
  private save(suites: SavedSuite[]): void {
    writeFileSync(`${this.file}.new`, JSON.stringify(suites, null, 2));
    renameSync(`${this.file}.new`, this.file);
    this.suites = suites;
  }
}

function freeName(name: string, taken: Set<string>, clashes: boolean): string {
  if (!clashes) return name;
  for (let number = 2; ; number++) {
    const ending = ` (${number})`;
    const candidate = name.slice(0, 60 - ending.length) + ending;
    if (!taken.has(key(candidate))) return candidate;
  }
}
