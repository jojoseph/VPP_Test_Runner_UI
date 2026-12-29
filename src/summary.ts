// Figures and wording for results. Used by the screens and the PDFs, so they always match.
import type { Status } from './results.ts';
import type { SavedResult } from './result-store.ts';

export const statusOrder: Status[] = ['passed', 'flaky', 'failed', 'skipped', 'not run'];

/** Percentage passed of the tests with a result. Never rounds up to 100. */
export function passRate({ counts }: Pick<SavedResult, 'counts'>): string {
  const passed = counts.passed + counts.flaky;
  const total = passed + counts.failed;
  if (!total) return 'No result';
  const rate = Math.round((passed / total) * 1000) / 10;
  return `${counts.failed ? Math.min(rate, 99.9) : rate}%`;
}

export function failuresByArea({ tests }: Pick<SavedResult, 'tests'>): [string, number][] {
  const failed = tests.filter((test) => test.status === 'failed');
  return [...Map.groupBy(failed, (test) => test.area)]
    .map(([area, list]): [string, number] => [area, list.length])
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function resultsByArea({ tests }: Pick<SavedResult, 'tests'>) {
  return [...Map.groupBy(tests, (test) => test.area)].map(([area, list]) => {
    const count = (status: Status) => list.filter((test) => test.status === status).length;
    const counts = Object.fromEntries(statusOrder.map((status) => [status, count(status)]));
    return { area, tests: list, counts: counts as Record<Status, number> };
  });
}

/** One or two sentences about the tests of a module. */
export function moduleSummary(tests: SavedResult['tests']): string {
  const { length } = tests;
  const count = (status: Status) => tests.filter((test) => test.status === status).length;
  const passed = count('passed') + count('flaky');
  const start =
    passed === length
      ? length === 1
        ? 'The test passed.'
        : `All ${length} tests passed.`
      : `${passed} of ${length} tests passed.`;
  const others = statusOrder
    .filter((status) => status !== 'passed' && count(status))
    .map((status) => {
      const ids = tests.filter((test) => test.status === status).map((test) => test.id);
      return `${status.charAt(0).toUpperCase()}${status.slice(1)}: ${ids.join(', ')}.`;
    });
  const problems = tests.filter((test) => test.calls?.problems).length;
  if (problems) others.push(`Tests with a possible API problem: ${problems}.`);
  return [start, ...others].join(' ');
}

export function slowest({ tests }: Pick<SavedResult, 'tests'>, limit: number) {
  return tests
    .filter((test) => test.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, limit);
}

/** Turns a Playwright error into one plain sentence. */
export function shortReason(error = ''): string {
  const find = (pattern: RegExp) => pattern.exec(error)?.[1];
  const time = find(/Test timeout of (\d+)ms/);
  if (time) return `The test took longer than ${Number(time) / 1000} seconds.`;

  const check = /expect\(\w*\)\.(not\.)?(\w+)\(/.exec(error);
  const names = [
    ...error
      .split('\n')
      .filter((line) => line.startsWith('Locator:'))
      .join()
      .matchAll(/(?:name: |getBy(?:Text|Label)\()'([^']+)'/g),
  ];
  const item = names.length ? `"${names.at(-1)![1]}"` : 'The expected item';
  const waited = find(/^Timeout:\s*(\d+)ms/m);
  const within = waited ? ` within ${Number(waited) / 1000} seconds` : '';
  if (check?.[2] === 'toBeVisible') {
    return check[1]
      ? `${item} was still shown${within && ` after ${Number(waited) / 1000} seconds`}.`
      : `${item} did not appear${within}.`;
  }
  const expected = find(/^Expected[^:\n]*:\s*(.+)$/m);
  const received = find(/^Received[^:\n]*:\s*(.+)$/m);
  if (check && !check[1] && expected && received) {
    return shorten(`Expected ${expected}, but found ${received}`);
  }
  const first = error.split('\n').find((line) => line.trim());
  return first ? shorten(first.replace(/^\s*(\w*Error: )+/, '')) : 'No reason was given.';
}

const shorten = (text: string) => (text.length > 200 ? `${text.slice(0, 197)}...` : text);

export function duration(seconds: number): string {
  if (seconds < 59.5) return `${Math.max(1, Math.round(seconds))} sec`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

export const dateTime = (value: string) =>
  new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

/** Used until a test has been run on this PC. */
const usualSeconds = 25;

/** Estimates the time from earlier runs on this PC. */
export function estimate(ids: string[], timings: Record<string, number>, browsers = 1): number {
  const known = Object.values(timings);
  const average = known.length ? known.reduce((a, b) => a + b, 0) / known.length : usualSeconds;
  return ids.reduce((total, id) => total + (timings[id] ?? average), 0) / browsers;
}
