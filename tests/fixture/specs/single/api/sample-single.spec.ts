import { expect, test } from '@playwright/test';

test('DEMO_007: the bet history has a player', { tag: '@AC-04' }, async ({}, testInfo) => {
  const attach = (name: string, value: unknown) =>
    testInfo.attach(name, { body: JSON.stringify(value), contentType: 'application/json' });
  // One transparent dot.
  const dot =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  await testInfo.attach('problem: The player', {
    body: Buffer.from(dot, 'base64'),
    contentType: 'image/png',
  });
  await attach('app-info', { version: 'single-3.4', server: 'http://single.example' });
  await attach('game-status', [
    { id: 'S', game: 'Soccer', subGame: '', needed: true, state: 'running', video: 'Streaming' },
    { id: 'N', game: 'NHL', subGame: '', needed: true, state: 'running', video: 'Canned Contents' },
  ]);
  await attach('network-log', {
    calls: [
      {
        kind: 'HTTP',
        name: 'Bet history',
        about: 'Lists the bets of the player',
        method: 'GET',
        url: 'http://single.example/bet-history',
        params: { playerUid: 'undefined' },
        status: 500,
        statusText: 'Server Error',
        requestHeaders: { accept: 'application/json' },
        responseHeaders: { 'content-type': 'text/plain' },
        timing: { connect: 1, wait: 20, download: 2 },
        size: 14,
        ms: 23,
        at: 2,
        response: 'Unknown player',
        problems: ['The server answered 500', 'The parameter "playerUid" is undefined'],
      },
    ],
    console: ['TypeError: player is undefined (http://single.example/app.js:10)'],
    pages: ['http://single.example/'],
    leftOut: 0,
  });
  await test.step('Open the launch link', async () => {});
  await test.step('Read the player', async () => {
    expect('undefined').toBe('JoBet123');
  });
});
