import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handSteps, reproduce, reproductionText } from '../src/reproduce.ts';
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
  assert.equal(shortReason(error), 'Still in English for el-GR: LIVE; Over 38.5');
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
    /TEST DETAILS\nLaunch: Single Game Launch\nEnvironment: QA2\nLaunch page: https:\/\/wallet\.example\/\nPlayer: JoBet123, USD/,
  );
  assert.match(text, /Language: Greek/);
  assert.match(
    text,
    /EXPECTED RESULT\nA bet is confirmed\.\n\nACTUAL RESULT\nThe bet was refused\n\nSTEPS TO REPRODUCE\n1\. Open the wallet\n2\. Put one bet on the slip\n {3}- Choose the event at 07:36 PM\n {3}- Click the price -110\n3\. Place the bet\n\nTEST/,
  );
  assert.ok(!text.includes('Close the browser'));
});

test('UI-AC-42: the steps to do by hand leave out checks and join repeated steps', () => {
  const at = (title: string, level = 0, failed = false) => ({ title, level, failed, seconds: 1 });
  const steps = [
    at('Create a launch link'),
    at('Open the wallet https://wallet.example/', 1),
    at('Check: The wallet should create a session ID', 2),
    at('Open the launch link'),
    at('Check that the first tile is shown'),
    at('Choose DECIMAL odds in the Settings'),
    at('Choose SETTINGS', 1),
    at('Check that the Settings is shown', 2),
    ...['NFL', 'NHL', 'Horses'].flatMap((name, index) => [
      at(`Read the prices of ${name}`),
      at(`Select tile ${index + 1}`, 1),
      at('Choose a later event', 1),
      at(`Choose the event at 11:1${index} PM`, 2),
    ]),
    at('Check: Not Decimal odds', 0, true),
    at('Close the browser'),
  ];
  assert.deepEqual(handSteps(steps), [
    { title: 'Launch the game with the test details below', details: [] },
    { title: 'Choose DECIMAL odds in the Settings', details: ['Choose SETTINGS'] },
    {
      title: 'Read the prices of each of these: NFL; NHL; Horses',
      details: ['Choose a later event'],
    },
  ]);
  // A change to the launch link is the cause of the fault, so it must be named.
  assert.deepEqual(
    handSteps([
      at('Create a launch link'),
      at('Replace the session with an unknown one'),
      at('Open the launch link'),
      at('Check that the error box is shown', 0, true),
    ]).map(({ title }) => title),
    [
      'Create a launch link with the test details below',
      'Replace the session with an unknown one',
      'Open the launch link',
    ],
  );
  assert.equal(
    shortReason(
      'Error: Tip 3 did not follow tip 2\n\nexpect(locator).toContainText(expected) failed\nExpected pattern: /3\\D+6/\nReceived string: "6 of 6"',
    ),
    'Tip 3 did not follow tip 2',
  );
  // A fault before the game opened needs the steps in the wallet.
  assert.deepEqual(
    handSteps([at('Create a launch link', 0, true), at('Open the wallet', 1, true)]),
    [{ title: 'Create a launch link', details: ['Open the wallet'] }],
  );
  assert.equal(handSteps([at('Check: The server answers', 0, true)]).length, 1);
  assert.match(
    shortReason('Test timeout of 9000ms exceeded.\n<div>…</div> intercepts pointer events'),
    /covered/,
  );
});
