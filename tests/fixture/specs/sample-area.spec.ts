import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('DEMO_001: passes', { tag: ['@positive', '@AC-01'] }, async ({}, testInfo) => {
  const attach = (name: string, value: unknown) =>
    testInfo.attach(name, { body: JSON.stringify(value), contentType: 'application/json' });
  await attach('app-info', { version: 'product-1.2', server: 'http://game.example', secret: 'x' });
  await attach('bets', [{ game: 'Dogs', subGame: 'Flats', placed: true, stakes: [0.5], note: '' }]);
  const bet = { game: 'Soccer', event: 'Reds vs Blues', market: 'Match Result', symbol: '$' };
  await attach('bet-money', [
    {
      ...bet,
      selection: 'Reds',
      price: '3.60',
      stake: 1,
      payout: 3.6,
      shown: 3.6,
      before: 100,
      afterBet: 98,
      state: 'Lost',
      paid: 0,
      afterResult: 98,
      history: 'Right',
      problems: [],
    },
    {
      ...bet,
      selection: 'Draw <b>',
      price: '2.00',
      stake: 1,
      payout: 2,
      before: 100,
      afterBet: 98,
      state: 'Open',
      problems: ['The balance is 98.00, but it should be 99.00'],
    },
    { ...bet, stake: 'wrong' },
  ]);
  await attach('network-log', {
    calls: [
      {
        kind: 'HTTP',
        method: 'GET',
        url: 'http://game.example/config',
        params: { currency: '' },
        status: 404,
        ms: 12,
        at: 1,
        response: 'Not here',
        problems: ['The server answered 404'],
      },
    ],
    console: [],
    leftOut: 0,
  });
  await attach('game-status', [
    { id: 'A', game: 'Horses', subGame: 'Flats', needed: true, state: 'running' },
    { id: 'B', game: 'Horses', subGame: 'Sprints', needed: false, state: 'down' },
    { id: 'C', game: 'Horses', subGame: 'Wrong', needed: true, state: 'unknown' },
  ]);
});

test('DEMO_002: fails and mentions a launch link', { tag: '@AC-02' }, () => {
  expect('https://game.example/start?launchToken=secret-value').toBe('something else');
});

test('DEMO_003: is skipped', { tag: '@AC-02' }, () => {
  test.skip();
});

test('DEMO_004: passes on the second attempt', { tag: '@AC-03' }, ({}, testInfo) => {
  expect(testInfo.retry).toBe(1);
});

test.describe('a group (with "special" $characters)', () => {
  test('DEMO_1000: passes inside a group', { tag: ['@positive', '@AC-03'] }, () => {});
});

test('DEMO_005: starts another program and never ends', async () => {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
  writeFileSync(process.env.CHILD_PID_FILE!, String(child.pid));
  await new Promise(() => {});
});

test('DEMO_006: receives the settings', () => {
  expect(process.env.TEST_ENV).toBe('qa');
  expect(process.env.PLAYER_ID).toBe('42');
});

test('has no ID', () => {});
