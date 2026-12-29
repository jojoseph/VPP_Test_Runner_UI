import type { RunEvent } from './reporter.ts';

/** The place for results of runs that do not belong to a saved suite. */
export const noSuite = 'none';

export type Status = 'passed' | 'failed' | 'flaky' | 'skipped' | 'not run';

export interface TestResult {
  id: string;
  status: Status;
  seconds: number;
  error?: string;
}

export interface RunResult {
  state: 'finished' | 'stopped' | 'error';
  startedAt: string;
  seconds: number;
  browsers?: number;
  counts: Record<Status, number>;
  tests: TestResult[];
  errors: string[];
}

const statuses = {
  expected: 'passed',
  unexpected: 'failed',
  flaky: 'flaky',
  skipped: 'skipped',
} as const;

/** Turns events into one result for each selected test. The last attempt decides the status. */
export function summarise(ids: string[], events: RunEvent[]) {
  const tests = new Map<string, TestResult>(
    ids.map((id) => [id, { id, status: 'not run', seconds: 0 }]),
  );
  const errors: string[] = [];
  let browsers: number | undefined;

  for (const event of events) {
    if (event.type === 'begin') browsers = event.browsers;
    if (event.type === 'error') errors.push(event.message);
    if (event.type !== 'test') continue;
    const test = tests.get(event.id);
    if (!test) {
      errors.push(`${event.id} ran but was not selected.`);
      continue;
    }
    test.status = event.interrupted ? 'not run' : statuses[event.outcome];
    test.seconds += event.seconds;
    test.error = event.error ?? test.error;
  }

  const counts: Record<Status, number> = {
    passed: 0,
    failed: 0,
    flaky: 0,
    skipped: 0,
    'not run': 0,
  };
  for (const test of tests.values()) counts[test.status]++;
  return { browsers, counts, tests: [...tests.values()], errors };
}
