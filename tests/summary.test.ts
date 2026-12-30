import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { cleanMoney } from '../src/details.ts';
import { moneyNotes, moneyTotals } from '../src/money.ts';
import { summaryHtml } from '../src/pdf.ts';
import type { Project } from '../src/project.ts';
import type { SavedResult } from '../src/result-store.ts';
import { summarise, type Status } from '../src/results.ts';
import { readSavedValues } from '../src/saved-values.ts';
import { duration, estimate, failuresByArea, passRate, shortReason } from '../src/summary.ts';
import { copyProject, newFolder } from './helpers.ts';

const counts = (changes: Partial<Record<Status, number>>) => ({
  counts: { passed: 0, failed: 0, flaky: 0, skipped: 0, 'not run': 0, ...changes },
});
const failure = (id: string, area: string, title = 'opens') =>
  ({ id, area, title, status: 'failed', seconds: 1, error: 'Error: broken' }) as const;

test('the pass rate leaves out skipped tests and never rounds up to 100%', () => {
  assert.equal(passRate(counts({ passed: 1, flaky: 1, skipped: 5 })), '100%');
  assert.equal(passRate(counts({ passed: 2, failed: 1 })), '66.7%');
  assert.equal(passRate(counts({ passed: 2499, failed: 1 })), '99.9%');
  assert.equal(passRate(counts({ skipped: 1, 'not run': 3 })), 'No result');
});

test('failures are counted by area, most first', () => {
  const tests = [failure('A_001', 'Login'), failure('B_001', 'Lobby'), failure('B_002', 'Lobby')];
  assert.deepEqual(failuresByArea({ tests }), [
    ['Lobby', 2],
    ['Login', 1],
  ]);
});

test('errors become one plain sentence', () => {
  const visible = `Error: expect(locator).toBeVisible() failed

Locator: locator('#appIframe').contentFrame().getByRole('heading', { name: 'An Error has occurred' })
Expected: visible
Timeout: 30000ms`;
  assert.equal(shortReason(visible), '"An Error has occurred" did not appear within 30 seconds.');
  assert.equal(
    shortReason('Error: expect(received).toBe(expected)\n\nExpected: 1\nReceived: 0'),
    'Expected 1, but found 0',
  );
  assert.match(shortReason('Test timeout of 60000ms exceeded.'), /longer than 60 seconds/);
  assert.equal(shortReason('TypeError: x is undefined\n  at y'), 'x is undefined');
  assert.equal(shortReason(), 'No reason was given.');
});

test('the expected time uses earlier runs, then a usual time', () => {
  assert.equal(estimate(['A_001', 'A_002'], {}), 50);
  assert.equal(estimate(['A_001', 'A_002'], { A_001: 10 }, 2), 10);
  assert.equal(duration(59.8), '1 min');
  assert.equal(duration(27000), '7 h 30 min');
});

test('UI-AC-11: the PDF treats titles as text and leaves out settings', () => {
  const result: SavedResult = {
    state: 'stopped',
    startedAt: '2026-12-29T10:00:00Z',
    seconds: 5,
    ...counts({ failed: 1 }),
    errors: [],
    environment: 'qa',
    settings: { playerId: 'player-42' },
    tests: [failure('A_001', 'Login', '<img src=x onerror=alert(1)>')],
  };
  const html = summaryHtml('VPP', 'A & B', result);
  assert.match(html, /&lt;img src=x/);
  assert.match(html, /A &amp; B/);
  assert.match(html, /stopped before it finished/);
  assert.doesNotMatch(html, /<img|player-42/);
});

test('UI-AC-47: the full PDF explains failed tests, and the summary does not', () => {
  const failed = { ...failure('A_001', 'Login', 'Error: No bets'), title: 'bets <b>are</b> shown' };
  const result: SavedResult = {
    state: 'finished',
    startedAt: '2026-12-29T10:00:00Z',
    seconds: 5,
    ...counts({ failed: 1 }),
    errors: [],
    environment: 'qa',
    settings: {},
    apps: { multi: { player: 'player-42', launcher: 'http://launcher.example/' } },
    tests: [failed],
  };
  const call = {
    kind: 'HTTP',
    name: 'Bet history',
    method: 'GET',
    url: 'http://game.example/bet-history',
    params: { playerUid: 'undefined' },
    status: 500,
    response: '<script>x</script>',
    ms: 30,
    at: 1,
    problems: ['The server answered 500'],
  };
  const step = { title: 'Open the bet history', seconds: 1, failed: true };
  const full = summaryHtml('VPP', 'Daily', result, [], {
    read: (key) =>
      key === 'A_001'
        ? {
            steps: [step],
            notes: [],
            calls: [call, { ...call, name: 'Configuration', status: 200, problems: [] }],
            console: ['Failed to load'],
            pictures: ['The place of the error'],
            leftOut: 0,
          }
        : undefined,
    picture: () => Buffer.from('picture'),
    about: { Login: 'Checks the login' },
  });
  for (const text of [
    'Steps to reproduce',
    '<li>Open the bet history</li>',
    'API calls to check first',
    'The server answered 500',
    '&lt;script&gt;',
    'Configuration',
    'Failed to load',
    'data:image/png;base64,cGljdHVyZQ==',
    'player-42',
    'Checks the login',
    'bets &lt;b&gt;are',
  ]) {
    assert.ok(full.toLowerCase().includes(text.toLowerCase()), text);
  }
  const summary = summaryHtml('VPP', 'Daily', result);
  assert.doesNotMatch(summary, /player-42|launcher\.example|Steps to reproduce|<img/);
});

test('UI-AC-48: the money of the bets is added up for each currency, and wrong amounts are marked', () => {
  const read = (id: string, ...rows: object[]) =>
    cleanMoney(
      rows.map((row) => ({ symbol: '$', state: 'Lost', stake: 1, paid: 0, ...row })),
      { id },
    )!;
  const first = read('A_001', { state: 'Won', stake: 0.1, payout: 0.3, shown: 0.3, paid: 0.3 });
  const old = read('A_002', { stake: 50 });
  const next = read(
    'A_002',
    { stake: 0.2, payout: 0.4, problems: ['Paid <b>'] },
    { symbol: '£', stake: 1000, payout: 2000 },
    { state: 'Not accepted', stake: 9 },
    { state: 'Unknown' },
  );
  const event = (id: string, money: typeof first) =>
    ({ type: 'test', id, outcome: 'flaky', interrupted: false, seconds: 1, money }) as const;
  const result = summarise(
    ['A_001', 'A_002'],
    [event('A_001', first), event('A_002', old), event('A_002', next)],
  );
  assert.equal(result.money?.length, 4);
  assert.deepEqual(moneyTotals(result.money), [
    { bets: 2, stakes: '$0.30', payouts: '$0.70', paid: '$0.30' },
    { bets: 1, stakes: '£1,000.00', payouts: '£2,000.00', paid: '£0.00' },
  ]);
  assert.deepEqual(
    moneyNotes(result.money).map((note) => note.text),
    ['Something is wrong with 1 of 4 bets.'],
  );
  assert.match(moneyNotes(next)[1].text, /a payment could not be checked/);

  const saved: SavedResult = {
    ...result,
    state: 'finished',
    startedAt: '2026-12-31T10:00:00Z',
    seconds: 5,
    environment: 'qa',
    settings: {},
    tests: [],
  };
  const full = { read: () => undefined, picture: () => undefined, about: {} };
  const html = summaryHtml('VPP', 'Daily', saved, [], full);
  assert.match(html, /Money of the bets/);
  assert.match(html, /WRONG: Paid &lt;b&gt;/);
  assert.match(html, /Accepted bets: 2/);
  assert.doesNotMatch(summaryHtml('VPP', 'Daily', saved), /Money of the bets/);
});

test('saved values come from the automation project, without the end of the URL', () => {
  const folder = newFolder();
  mkdirSync(path.join(folder, 'environments'));
  mkdirSync(path.join(folder, 'test-data'));
  writeFileSync(path.join(folder, 'package.json'), '{"type":"module"}');
  writeFileSync(path.join(folder, '.env'), 'PLAYER_ID=7\nLAUNCHER_URL=http://a.b/c?token=x\n');
  writeFileSync(
    path.join(folder, 'environments/index.ts'),
    "export const environments = { qa: { launcherUrl: 'http://a.b/' } };",
  );
  writeFileSync(
    path.join(folder, 'test-data/player.ts'),
    'export const player = { id: process.env.PLAYER_ID, currency: "GBP" };',
  );
  const { LAUNCHER_URL: _url, PLAYER_ID: _id, ...env } = process.env;
  const script = path.join(import.meta.dirname, '../projects/vpp-values.mjs');
  const output = execFileSync(process.execPath, [script, folder], {
    env: { ...env, TEST_ENV: 'qa' },
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const values = JSON.parse(output.toString());
  assert.equal(values.playerId, '7');
  assert.equal(values.launcherUrl, 'http://a.b/c');
});

test('UI-AC-23: environments and approved addresses follow the scripts', async () => {
  const folder = newFolder();
  mkdirSync(path.join(folder, 'environments'));
  mkdirSync(path.join(folder, 'test-data'));
  writeFileSync(path.join(folder, 'package.json'), '{"type":"module"}');
  writeFileSync(path.join(folder, '.env'), 'TEST_ENV=removed\n');
  writeFileSync(path.join(folder, 'test-data/player.ts'), 'export const player = {};');
  const write = (names: string[]) => {
    const all = names.map((name) => [name, { launcherUrl: `http://${name}.example/start` }]);
    const code = `export const environments = ${JSON.stringify(Object.fromEntries(all))};`;
    writeFileSync(path.join(folder, 'environments/index.ts'), code);
  };
  const project: Project = {
    ...copyProject(),
    folder,
    valuesScript: 'vpp-values.mjs',
    environments: [],
    approvedOrigins: [],
  };
  write(['qa', 'dev1']);
  assert.equal((await readSavedValues(project)).environment, 'qa');
  assert.deepEqual(project.environments, ['qa', 'dev1']);
  write(['qa', 'dev1', 'dev2']);
  await readSavedValues(project);
  assert.deepEqual(project.environments, ['qa', 'dev1', 'dev2']);
  assert.ok(project.approvedOrigins.includes('http://dev2.example'));
  write(['dev1']);
  await assert.rejects(readSavedValues(project), /"qa" is not in the scripts/);
});
