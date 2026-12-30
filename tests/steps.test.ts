import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reproduce, reproductionText } from '../src/reproduce.ts';
import type { SavedResult } from '../src/result-store.ts';
import { readSteps, stoppedAt, type RawStep } from '../src/steps.ts';
import { endOf, fileTime, shortReason } from '../src/summary.ts';

const step = (category: string, title: string, changes: Partial<RawStep> = {}): RawStep => ({
  category,
  title,
  duration: 1000,
  steps: [],
  ...changes,
});

test('UI-AC-37: recorded steps become sentences, without the work of Playwright itself', () => {
  const steps = readSteps([
    step('hook', 'Before Hooks', {
      steps: [
        step('fixture', 'Fixture "page"', { steps: [step('pw:api', 'Create page')] }),
        step('fixture', 'Fixture "launchUrl"', { steps: [step('test.step', 'Open the wallet')] }),
      ],
    }),
    step('expect', 'Expect "toBeVisible"', { params: { locator: 'the balance' } }),
    step('expect', 'Expect "toBeVisible"', { params: { locator: "locator('.scrollable')" } }),
    step('expect', 'Balance in es-ES', { params: { expected: '' } }),
    step('test.step', 'Open the game Dogs', {
      error: {},
      steps: [
        step('pw:api', 'Wait for timeout'),
        step('pw:api', 'Click', { error: {}, params: { locator: "getByText('Dogs')" } }),
      ],
    }),
    step('hook', 'After Hooks', { steps: [step('pw:api', 'Close context')] }),
  ]);
  assert.deepEqual(
    steps.map(({ title, level, failed }) => [title, level, failed]),
    [
      ['Open the wallet', 0, false],
      ['Check that the balance is shown', 0, false],
      ['Check that the item is shown', 0, false],
      ['Check: Balance in es-ES', 0, false],
      ['Open the game Dogs', 0, true],
      ['Click "Dogs"', 1, true],
    ],
  );
  assert.equal(stoppedAt(steps), 5);
});

test('UI-AC-37: a described item is named in the reason', () => {
  const error =
    'Error: expect(locator).toBeVisible() failed\n\nLocator:  the balance\nTimeout:  5000ms';
  assert.equal(shortReason(error), 'The balance did not appear within 5 seconds.');
});

test('UI-AC-36: the reason names the words that are still in English', () => {
  const error =
    'Error: Still in English for el-GR\n\nexpect(received).toEqual(expected) // deep equality\n\n- Array []\n+ Array [\n+   "LIVE",\n+   "Over 38.5",\n+ ]';
  assert.equal(shortReason(error), 'Still in English for el-GR: LIVE, Over 38.5');
});

test('UI-AC-38: file names hold the local date and time', () => {
  assert.equal(fileTime(new Date(2026, 11, 3, 9, 5).toISOString()), '2026-12-03 09-05');
  const run = { startedAt: '2026-12-30T10:00:00.000Z', seconds: 90 };
  assert.equal(endOf(run), '2026-12-30T10:01:30.000Z');
});

test('UI-AC-42: a failed test can be reproduced from its steps', () => {
  const step = (title: string, level: number, failed = false) => ({
    title,
    level,
    failed,
    seconds: 1,
  });
  const steps = [
    step('Open the wallet', 0),
    step('Put one bet on the slip', 0),
    step('Choose the event at 07:36 PM', 1),
    step('Click the price -110', 1),
    step('Place the bet', 0, true),
    step('Close the browser', 0),
  ];
  const failed = {
    id: 'SINGLE_009',
    title: 'a bet is confirmed',
    launch: 'single',
    error: 'Error: The bet was refused',
  } as SavedResult['tests'][number];
  const result = {
    environment: 'qa2',
    startedAt: '2026-12-30T10:00:00.000Z',
    tests: [failed],
    apps: { single: { player: 'JoBet123', currency: 'USD', launcher: 'https://wallet.example/' } },
  } as unknown as SavedResult;
  const text = reproductionText(reproduce(result, failed, steps, 'Greek'));
  assert.match(
    text,
    /Environment: QA2\nLaunch page: https:\/\/wallet\.example\/\nPlayer: JoBet123, USD/,
  );
  assert.match(text, /Language: Greek/);
  assert.match(
    text,
    /1\. Open the wallet\n2\. Put one bet on the slip\n {3}2\.1\. Choose the event at 07:36 PM\n {3}2\.2\. Click the price -110\n3\. Place the bet\n\nEXPECTED RESULT\nA bet is confirmed\.\n\nACTUAL RESULT\nThe bet was refused/,
  );
  assert.ok(!text.includes('Close the browser'));
});
