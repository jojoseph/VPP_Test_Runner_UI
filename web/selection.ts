// Selection rules, kept apart from the screens so they can be tested alone.
import type { LaunchType } from '../src/area.ts';
import type { SuiteName, TestCase } from '../src/catalogue.ts';
import type { Settings } from '../src/settings-rules.ts';

export interface Filter {
  suite: SuiteName;
  words: string;
  area: string;
  /** Empty shows both launch types. */
  launch: '' | LaunchType;
  only: '' | 'selected' | 'new';
}

export type Row =
  | { kind: 'area'; area: string; tests: TestCase[]; open: boolean }
  | { kind: 'test'; test: TestCase };

export function filterTests(
  tests: TestCase[],
  filter: Filter,
  selected: ReadonlySet<string>,
  newIds: ReadonlySet<string>,
): TestCase[] {
  const words = filter.words.toLowerCase().split(/\s+/).filter(Boolean);
  return tests.filter(
    (test) =>
      test.suites.includes(filter.suite) &&
      (!filter.launch || test.launch === filter.launch) &&
      (!filter.area || test.area === filter.area) &&
      (filter.only !== 'selected' || selected.has(test.id)) &&
      (filter.only !== 'new' || newIds.has(test.id)) &&
      words.every((word) => `${test.id} ${test.title} ${test.area}`.toLowerCase().includes(word)),
  );
}

export function buildRows(shown: TestCase[], isOpen: (area: string) => boolean): Row[] {
  const rows: Row[] = [];
  for (const [area, tests] of Map.groupBy(shown, (test) => test.area)) {
    const open = isOpen(area);
    rows.push({ kind: 'area', area, tests, open });
    if (open) rows.push(...tests.map((test): Row => ({ kind: 'test', test })));
  }
  return rows;
}

export function countSelected(tests: TestCase[], selected: ReadonlySet<string>): number {
  return tests.reduce((count, test) => count + Number(selected.has(test.id)), 0);
}

export function setSelected(
  selected: ReadonlySet<string>,
  ids: string[],
  on: boolean,
): ReadonlySet<string> {
  const next = new Set(selected);
  for (const id of ids) {
    if (on) next.add(id);
    else next.delete(id);
  }
  return next;
}

/** Visible tests between two tests. Tests inside a closed area are left out. */
export function rangeIds(rows: Row[], from: string, to: string): string[] {
  const ids = rows.flatMap((row) => (row.kind === 'test' ? [row.test.id] : []));
  const [start, end] = [ids.indexOf(from), ids.indexOf(to)].sort((a, b) => a - b);
  return start < 0 ? [to] : ids.slice(start, end + 1);
}

/** Compares settings without looking at the order of the fields. */
export function sameSettings(a: Settings, b: Settings): boolean {
  const text = (settings: Settings) => JSON.stringify(Object.entries(settings).sort());
  return text(a) === text(b);
}

export function sameIds(a: Iterable<string>, b: Iterable<string>): boolean {
  const [first, second] = [new Set(a), new Set(b)];
  return first.size === second.size && first.isSubsetOf(second);
}
