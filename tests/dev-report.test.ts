import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launchOf } from '../src/area.ts';
import type { NetworkCall, TestDetails } from '../src/details.ts';
import { curl, developerReport, findSuspects, listParams } from '../src/dev-report.ts';

const call = (changes: Partial<NetworkCall>): NetworkCall => ({
  kind: 'HTTP',
  method: 'GET',
  url: 'http://game.example/config',
  params: {},
  at: 1,
  problems: [],
  ...changes,
});
const slow = call({
  name: 'Balance',
  problems: ['Slow: 4000 ms'],
  url: 'http://game.example/slow',
});
const wrong = call({
  name: 'Bet history',
  params: { playerUid: 'undefined', channel: '' },
  problems: ['The parameter "playerUid" is undefined', 'The parameter "brandId" is missing'],
});
const refused = call({
  name: 'Sign in',
  method: 'POST',
  request: `{"name":"O'Neil"}`,
  status: 500,
  statusText: 'Server Error',
  response: 'Broken',
  problems: ['The server answered 500'],
});

test('UI-AC-33: the most likely cause comes first, and repeats are shown once', () => {
  const picture = call({ url: 'http://cdn.example/a.png', problems: ['The server answered 404'] });
  const found = findSuspects([slow, picture, wrong, call({}), refused, { ...refused }]);
  assert.deepEqual(found, [refused, wrong, slow, picture]);
});

test('UI-AC-33: missing and wrong parameters are named', () => {
  assert.deepEqual(listParams(wrong), [
    { name: 'brandId', value: '(not sent)', problem: 'is missing' },
    { name: 'playerUid', value: 'undefined', problem: 'is not a real value' },
    { name: 'channel', value: '(empty)', problem: undefined },
  ]);
});

test('UI-AC-34: the report for a developer holds the request, the response and the console', () => {
  const details: TestDetails = {
    steps: [{ title: 'Open the game', seconds: 1, failed: true }],
    notes: [],
    calls: [wrong, refused],
    console: ['TypeError: x is undefined'],
    pages: ['http://game.example/'],
    leftOut: 0,
  };
  const text = developerReport(
    { id: 'A_001', title: 'Opens', reason: 'It broke', facts: [['Environment', 'QA']] },
    details,
  );
  for (const part of [
    'A_001: Opens',
    'Environment: QA',
    'Failed step: Open the game',
    '1. Sign in',
    'Result: 500 Server Error',
    'Broken',
    'brandId = (not sent)   <-- is missing',
    'TypeError: x is undefined',
  ]) {
    assert.ok(text.includes(part), part);
  }
  assert.ok(curl(refused).includes(`'{"name":"O'\\''Neil"}'`));
});

test('UI-AC-30: the folder decides the launch type', () => {
  assert.equal(launchOf('single\\api\\a.spec.ts'), 'single');
  assert.equal(launchOf('games/single/a.spec.ts'), 'multi');
});
