import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCatalogue } from '../src/catalogue.ts';

const file = (name: string, specs: [string, string[]][]) => ({
  title: name,
  specs: specs.map(([title, tags]) => ({ title, tags, file: name })),
});
const idsIn = (catalogue: ReturnType<typeof buildCatalogue>, suite: string) =>
  catalogue.tests.filter((t) => t.suites.includes(suite as never)).map((t) => t.id);

test('UI-AC-07: suites follow the rules, one area at a time', () => {
  const catalogue = buildCatalogue(
    [
      file('games/tagged.spec.ts', [
        ['A_001: one', ['positive', 'smoke', 'AC-01']],
        ['A_002: negative', ['negative', 'AC-02']],
        ['A_003: positive', ['positive', 'AC-02']],
        ['A_004: covered', ['negative', 'AC-01']],
        ['A_005: asked for', ['sanity', 'AC-01']],
      ]),
      file('games/untagged.spec.ts', [
        ['B_001: negative', ['negative', 'AC-01']],
        ['B_002: positive', ['positive', 'AC-01']],
        ['B_003: kept out', ['not-sanity', 'AC-09']],
      ]),
    ],
    [],
  );
  assert.deepEqual(idsIn(catalogue, 'smoke'), ['A_001', 'B_002']);
  assert.deepEqual(idsIn(catalogue, 'sanity'), ['A_001', 'A_003', 'A_005', 'B_002']);
  assert.equal(idsIn(catalogue, 'regression').length, 8);
});

test('criteria of the single game suite are told apart from its test cases', () => {
  const { tests } = buildCatalogue(
    [file('single/games/a.spec.ts', [['SLP_001: a', ['positive', 'SG-SLP-AC01', 'SG-SLP-001']]])],
    [],
  );
  assert.deepEqual(tests[0]?.criteria, ['SG-SLP-AC01']);
  assert.deepEqual(tests[0]?.tags, ['positive', 'SG-SLP-001']);
});

test('IDs above 999 are sorted by number', () => {
  const { tests } = buildCatalogue(
    [
      file('a.spec.ts', [
        ['A_1000: b', []],
        ['A_200: a', []],
      ]),
    ],
    [],
  );
  assert.deepEqual(
    tests.map((t) => t.id),
    ['A_200', 'A_1000'],
  );
});

test('a test that cannot be offered is explained and does not hide the others', () => {
  const { tests, problems } = buildCatalogue(
    [
      file('a.spec.ts', [
        ['no ID', []],
        ['A_001: ok', []],
        ['A_001: again', []],
        ['A_002: x › y', []],
      ]),
    ],
    [],
  );
  assert.deepEqual(
    tests.map((t) => t.id),
    ['A_001'],
  );
  assert.equal(problems.length, 3);
});
