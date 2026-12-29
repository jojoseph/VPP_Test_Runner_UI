import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { TestCase } from './catalogue.ts';
import type { RunResult, TestResult } from './results.ts';
import type { Settings } from './settings-rules.ts';

export interface SavedResult extends RunResult {
  environment: string;
  /** Where the tests ran, if it was not this PC. */
  source?: 'GitHub Actions';
  settings: Settings;
  /** Title and area are kept, because the scripts may change after the run. */
  tests: (TestResult & { title: string; area: string })[];
}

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
    const cases = new Map(tests.map((test) => [test.id, test]));
    this.put(slot, {
      ...result,
      environment,
      settings,
      tests: result.tests.map((test) => {
        const { title, area } = cases.get(test.id)!;
        return { ...test, title, area };
      }),
    });
  }

  put(slot: string, saved: SavedResult): void {
    const file = path.join(this.folder, `${slot}.json`);
    writeFileSync(`${file}.new`, JSON.stringify(saved, null, 2));
    renameSync(`${file}.new`, file);
    this.results.set(slot, saved);
  }

  remove(slot: string): void {
    this.results.delete(slot);
    rmSync(path.join(this.folder, `${slot}.json`), { force: true });
  }
}
