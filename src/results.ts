import type { AppDetails, BetResult, CallCount, GameStatus } from './details.ts';
import type { RunEvent } from './reporter.ts';

/** The place for results of runs that do not belong to a saved suite. */
export const noSuite = 'none';

export type Status = 'passed' | 'failed' | 'flaky' | 'skipped' | 'not run';

export interface TestResult {
  id: string;
  status: Status;
  seconds: number;
  error?: string;
  calls?: CallCount;
}

export interface RunResult {
  state: 'finished' | 'stopped' | 'error';
  startedAt: string;
  seconds: number;
  browsers?: number;
  counts: Record<Status, number>;
  tests: TestResult[];
  errors: string[];
  /** What was tested, if a test in the run reported it. */
  app?: AppDetails;
  games?: GameStatus[];
  bets?: BetResult[];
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
  let app: AppDetails | undefined;
  let games: GameStatus[] | undefined;
  let bets: BetResult[] | undefined;

  for (const event of events) {
    if (event.type === 'begin') browsers = event.browsers;
    if (event.type === 'error') errors.push(event.message);
    if (event.type !== 'test') continue;
    const test = tests.get(event.id);
    if (!test) {
      errors.push(`${event.id} ran but was not selected.`);
      continue;
    }
    if (event.app) app = { ...app, ...event.app };
    games = event.games ?? games;
    bets = event.bets ?? bets;
    test.calls = event.calls ?? test.calls;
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
  return { browsers, app, games, bets, counts, tests: [...tests.values()], errors };
}
