import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TestCase } from '../src/catalogue.ts';
import { buildRows, filterTests, rangeIds, sameIds, setSelected } from '../web/selection.ts';

const make = (id: string, area: string, suites: TestCase['suites']): TestCase => ({
  id,
  title: `title of ${id}`,
  area,
  launch: area === 'Lobby' ? 'multi' : 'single',
  file: `${area}.spec.ts`,
  listLine: '',
  criteria: [],
  tags: [],
  suites,
});
const tests = [
  make('A_001', 'Login', ['regression', 'smoke']),
  make('A_002', 'Login', ['regression']),
  make('B_001', 'Lobby', ['regression', 'smoke']),
  make('B_002', 'Lobby', ['regression']),
];
const all = { suite: 'regression', words: '', area: '', launch: '', only: '' } as const;
const ids = (list: TestCase[]) => list.map((item) => item.id);

test('filters work together', () => {
  const selected = new Set(['A_002', 'B_001']);
  const find = (filter: object) =>
    ids(filterTests(tests, { ...all, ...filter }, selected, new Set(['B_002'])));
  assert.deepEqual(find({ suite: 'smoke' }), ['A_001', 'B_001']);
  assert.deepEqual(find({ words: 'LOBBY 002' }), ['B_002']);
  assert.deepEqual(find({ only: 'selected', area: 'Login' }), ['A_002']);
  assert.deepEqual(find({ only: 'new' }), ['B_002']);
  assert.deepEqual(find({ launch: 'single' }), ['A_001', 'A_002']);
});

test('a shift-click range covers only visible tests', () => {
  const rows = buildRows(tests, (area) => area !== 'Login');
  assert.deepEqual(rangeIds(rows, 'B_002', 'B_001'), ['B_001', 'B_002']);
  assert.deepEqual(rangeIds(rows, 'A_001', 'B_002'), ['B_002']);
});

test('selecting returns a new set, so Undo can restore the old one', () => {
  const before = new Set(['A_001']);
  assert.deepEqual([...setSelected(before, ['A_002'], true)], ['A_001', 'A_002']);
  assert.deepEqual([...before], ['A_001']);
  assert.ok(sameIds(['A_001', 'B_001'], ['B_001', 'A_001']));
  assert.ok(!sameIds(['A_001'], ['B_001']));
});
