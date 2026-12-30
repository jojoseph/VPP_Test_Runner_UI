import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import type { LaunchType } from './area.ts';
import type { TestCase } from './catalogue.ts';
import type { TestDetails } from './details.ts';
import { pictureFile, type RunResult, type TestResult } from './results.ts';
import { fullUrls, withoutFullUrls, type Settings } from './settings-rules.ts';

export interface SavedResult extends RunResult {
  environment: string;
  /** Where the tests ran, if it was not this PC. */
  source?: 'GitHub Actions';
  settings: Settings;
  /** A full game URL was used. It is not kept, because it holds a session. */
  fullUrl?: boolean;
  /** Title and area are kept, because the scripts may change after the run. */
  tests: (TestResult & { title: string; area: string; launch?: LaunchType })[];
}

/** Folder where a run writes its details, until its result is saved. */
export const newDetails = 'new-details';

/** Folder where a run writes its reports, until its result is saved. */
export const newReports = 'new-reports';

/** Keeps only the latest result of each suite. */
export class ResultStore {
  private readonly folder: string;
  private readonly results = new Map<string, SavedResult>();

  constructor(dataFolder: string) {
    this.folder = path.join(dataFolder, 'results');
    mkdirSync(this.folder, { recursive: true });
    for (const file of readdirSync(this.folder)) {
      if (!file.endsWith('.json')) continue;
      try {
        const text = readFileSync(path.join(this.folder, file), 'utf8');
        this.results.set(path.basename(file, '.json'), JSON.parse(text));
      } catch {
        console.error(`The saved result ${file} is damaged and is not shown.`);
      }
    }
  }

  /** Steps and API calls of one test. The key names its language, if one was chosen. */
  details(slot: string, key: string): TestDetails | undefined {
    const file = path.join(this.detailsFolder(slot), `${key}.json`);
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
  }

  /** The file of one picture, counted from 0. */
  picture(slot: string, key: string, index: number): Buffer | undefined {
    if (!this.details(slot, key)?.pictures?.[index]) return undefined;
    const file = path.join(this.detailsFolder(slot), pictureFile(key, index));
    return existsSync(file) ? readFileSync(file) : undefined;
  }

  /** Folder with the reports of all results. Each has its own folder, named after its slot. */
  get reportsFolder(): string {
    return path.join(this.folder, '..', 'reports');
  }

  private detailsFolder(slot: string): string {
    return path.join(this.folder, '..', 'details', slot);
  }

  get(slot: string): SavedResult | undefined {
    return this.results.get(slot);
  }

  /** Suite IDs with a result, latest run first. */
  list(): { slot: string; startedAt: string }[] {
    return [...this.results]
      .map(([slot, { startedAt }]) => ({ slot, startedAt }))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  /** Seconds that each test took in its latest saved run. */
  timings(): Record<string, number> {
    const timings: Record<string, number> = {};
    for (const { slot } of this.list().reverse()) {
      for (const test of this.results.get(slot)!.tests) {
        // The pipeline machine is not as fast or slow as this PC.
        if (this.results.get(slot)!.source) continue;
        if (test.status !== 'not run' && test.status !== 'skipped') timings[test.id] = test.seconds;
      }
    }
    return timings;
  }

  save(
    slot: string,
    result: RunResult,
    tests: TestCase[],
    settings: Settings,
    environment: string,
  ): void {
    const details = path.join(this.folder, '..', newDetails);
    const cases = new Map(tests.map((test) => [test.id, test]));
    this.put(slot, {
      ...result,
      environment,
      settings: withoutFullUrls(settings),
      fullUrl: fullUrls.some((name) => settings[name]) || undefined,
      tests: result.tests.map((test) => {
        const { title, area, launch } = cases.get(test.id)!;
        return { ...test, title, area, launch };
      }),
    });
    if (existsSync(details)) {
      mkdirSync(path.dirname(this.detailsFolder(slot)), { recursive: true });
      renameSync(details, this.detailsFolder(slot));
    }
    const reports = path.join(this.folder, '..', newReports);
    if (existsSync(reports)) {
      mkdirSync(this.reportsFolder, { recursive: true });
      renameSync(reports, path.join(this.reportsFolder, slot));
    }
  }

  put(slot: string, saved: SavedResult): void {
    // These belong to the earlier result.
    this.removeFiles(slot);
    const file = path.join(this.folder, `${slot}.json`);
    writeFileSync(`${file}.new`, JSON.stringify(saved, null, 2));
    renameSync(`${file}.new`, file);
    this.results.set(slot, saved);
  }

  remove(slot: string): void {
    this.results.delete(slot);
    rmSync(path.join(this.folder, `${slot}.json`), { force: true });
    this.removeFiles(slot);
  }

  private removeFiles(slot: string): void {
    for (const folder of [this.detailsFolder(slot), path.join(this.reportsFolder, slot)]) {
      rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
    }
  }
}
