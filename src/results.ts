import type { LaunchType } from './area.ts';
import type {
  AppDetails,
  AppsByLaunch,
  BetResult,
  CallCount,
  GameStatus,
  MoneyRow,
} from './details.ts';
import type { RunEvent } from './reporter.ts';

/** The place for results of runs that do not belong to a saved suite. */
export const noSuite = 'none';

export type Status = 'passed' | 'failed' | 'flaky' | 'skipped' | 'not run';

export interface TestResult {
  id: string;
  /** Set when languages were chosen. The test then has one result for each. */
  language?: string;
  status: Status;
  seconds: number;
  error?: string;
  calls?: CallCount;
}

/** Tells the results of one test in several languages apart. */
export const keyOf = ({ id, language }: Pick<TestResult, 'id' | 'language'>): string =>
  language ? `${id}@${language}` : id;

/** Name of the file with one picture of a failed test. */
export const pictureFile = (key: string, index: number): string => `${key}-${index + 1}.png`;

export interface RunResult {
  state: 'finished' | 'stopped' | 'error';
  startedAt: string;
  seconds: number;
  browsers?: number;
  counts: Record<Status, number>;
  tests: TestResult[];
  errors: string[];
  /** What was tested, if a test in the run reported it. */
  apps?: AppsByLaunch;
  /** Results from before there were two launch types. */
  app?: AppDetails;
  games?: GameStatus[];
  bets?: BetResult[];
  /** The money of every bet that a test placed. */
  money?: MoneyRow[];
}

export const appsOf = ({ apps, app }: Pick<RunResult, 'apps' | 'app'>): AppsByLaunch =>
  apps ?? (app ? { multi: app } : {});

/** The latest list of a launch type replaces its earlier one, and keeps that of the other type. */
function replace<T extends { launch?: LaunchType; language?: string }>(
  old: T[] | undefined,
  next: T[] | undefined,
  launch: LaunchType,
  language?: string,
): T[] | undefined {
  if (!next) return old;
  const isOther = (item: T) => (item.launch ?? 'multi') !== launch || item.language !== language;
  return [...(old ?? []).filter(isOther), ...next];
}

const statuses = {
  expected: 'passed',
  unexpected: 'failed',
  flaky: 'flaky',
  skipped: 'skipped',
} as const;

/** Turns events into one result for each selected test. The last attempt decides the status. */
export function summarise(ids: string[], events: RunEvent[], languages: string[] = []) {
  const tests = new Map<string, TestResult>(
    (languages.length ? languages : [undefined]).flatMap((language) =>
      ids.map((id): [string, TestResult] => [
        keyOf({ id, language }),
        { id, language, status: 'not run', seconds: 0 },
      ]),
    ),
  );
  const errors: string[] = [];
  let browsers: number | undefined;
  let apps: AppsByLaunch | undefined;
  let games: GameStatus[] | undefined;
  let bets: BetResult[] | undefined;
  // A repeated test replaces only its own bets.
  const money = new Map<string, MoneyRow[]>();

  for (const event of events) {
    if (event.type === 'begin') browsers = event.browsers;
    if (event.type === 'error') errors.push(event.message);
    if (event.type !== 'test') continue;
    const test = tests.get(keyOf(event));
    if (!test) {
      errors.push(`${event.id} ran but was not selected.`);
      continue;
    }
    const { launch = 'multi' } = event;
    if (event.app) apps = { ...apps, [launch]: { ...apps?.[launch], ...event.app } };
    games = replace(games, event.games, launch);
    bets = replace(bets, event.bets, launch, event.language);
    if (event.money) money.set(keyOf(event), event.money);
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
  return {
    browsers,
    apps,
    games,
    bets,
    money: money.size ? [...money.values()].flat() : undefined,
    counts,
    tests: [...tests.values()],
    errors,
  };
}
