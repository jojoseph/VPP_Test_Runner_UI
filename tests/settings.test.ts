import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { Project } from '../src/project.ts';
import { redact } from '../src/redact.ts';
import { findProblem } from '../src/settings-rules.ts';
import { buildEnv, runOptions } from '../src/settings.ts';
import { writeSuiteFile } from '../src/suite-file.ts';

function project(env = ''): Project {
  const folder = mkdtempSync(path.join(tmpdir(), 'runner-'));
  writeFileSync(path.join(folder, '.env'), env);
  return {
    name: 'Demo',
    folder,
    exclude: [],
    defaultEnvironment: 'qa',
    environments: ['qa', 'dev'],
    languages: [
      { code: 'es-ES', name: 'Spanish (Spain)' },
      { code: 'el-GR', name: 'Greek' },
    ],
    valuesScript: '',
    approvedOrigins: ['http://qa.example'],
    maxBrowsers: 2,
    maxTabs: 3,
    gameDomains: ['example'],
    pipelineUrl: '',
    share: [],
    watch: [],
  };
}

test('UI-AC-01: with nothing entered, saved values and defaults are used', () => {
  assert.equal(buildEnv(project(), {}, {}).TEST_ENV, 'qa');
  assert.equal(buildEnv(project('TEST_ENV=dev'), {}, {}).TEST_ENV, undefined); // .env applies
  assert.equal(buildEnv(project('TEST_ENV=removed'), {}, {}).TEST_ENV, 'qa');
});

test('UI-AC-02: entered values win, and an old URL does not beat a chosen environment', () => {
  const saved = project('LAUNCHER_URL=http://qa.example/old');
  const env = buildEnv(saved, { environment: 'qa', playerId: '7' }, { PLAYER_ID: '1' });
  assert.equal(env.PLAYER_ID, '7');
  assert.equal(env.LAUNCHER_URL, '');
});

test('UI-AC-03: only approved addresses are accepted, wherever they were set', () => {
  assert.ok(buildEnv(project(), { launcherUrl: 'http://qa.example/start' }, {}));
  for (const url of [
    'http://qa.example.evil.com/',
    'https://qa.example/',
    'http://qa.example:81/',
    'http://user@qa.example/',
    'http://qa.example@evil.com/',
    'file:///c:/x',
    'nonsense',
    'http://qa.example/?launchToken=secret',
  ]) {
    assert.throws(() => buildEnv(project(), { launcherUrl: url }, {}), /approved|Remove the/, url);
  }
  assert.throws(() => buildEnv(project(), {}, { LAUNCHER_URL: 'http://evil.com' }), /approved/);
  assert.throws(() => buildEnv(project('LAUNCHER_URL=http://evil.com'), {}, {}), /approved/);
});

test('a new currency needs a matching player and symbol', () => {
  assert.throws(() => buildEnv(project(), { currency: 'EUR' }, {}), /player ID/);
  assert.throws(() => buildEnv(project(), { currency: 'EUR', playerId: '2' }, {}), /symbol/);
});

test('UI-AC-13: one browser by default and never more than the limit', () => {
  assert.deepEqual(runOptions(project(), {}), ['--workers=1', '--retries=0']);
  assert.ok(runOptions(project(), { headed: true }).includes('--headed')); // UI-AC-29
  for (const browsers of [0, 3, 1.5, NaN]) {
    assert.throws(() => runOptions(project(), { browsers }), /Browsers/);
  }
});

test('UI-AC-14: links and tokens are removed from messages', () => {
  const id = '123e4567-e89b-12d3-a456-426614174000';
  const text = redact(
    `\u001b[31mopen http://a.b/c?launchToken=${id}\u001b[0m {"token":"abc"} ${id}`,
  );
  assert.equal(text, 'open [link removed] {"token":"[removed]"} [removed]');
});

test('UI-AC-31: a full game URL is used for one run and never shared', () => {
  const url = 'https://new.example/?sessionid=secret';
  assert.equal(buildEnv(project(), { singleGameUrl: url }, {}).SINGLE_GAME_URL, url);
  // An old value on this PC is not used by accident.
  assert.equal(buildEnv(project(`MULTI_GAME_URL=${url}`), {}, {}).MULTI_GAME_URL, '');
  for (const wrong of ['https://example.evil.com/', 'https://notexample/', 'file:///x', 'x']) {
    assert.throws(() => buildEnv(project(), { multiGameUrl: wrong }, {}), /must be on/, wrong);
  }
  const suite = { name: 'A', ids: ['A_001'], settings: { playerId: '7', singleGameUrl: url } };
  const file = writeSuiteFile([suite]);
  assert.doesNotMatch(file, /secret/);
  assert.match(file, /playerId/);
});

test('UI-AC-35: tabs share one browser', () => {
  assert.equal(buildEnv(project(), { tabs: 3 }, {}).SHARED_BROWSER, '1');
  assert.equal(buildEnv(project(), {}, {}).SHARED_BROWSER, '');
  assert.ok(runOptions(project(), { tabs: 3 }).includes('--workers=3'));
  assert.throws(() => buildEnv(project(), { tabs: 4 }, {}), /between 1 and 3/);
  assert.throws(() => buildEnv(project(), { tabs: 2, browsers: 2 }, {}), /share one browser/);
  assert.throws(
    () => buildEnv(project(), { tabs: 2, multiGameUrl: 'https://a.example/' }, {}),
    /one at a time/,
  );
});

test('UI-AC-36: only known languages are accepted, and not with a full game URL', () => {
  const check = (settings: object) => findProblem(project(), settings);
  assert.equal(check({ languages: 'es-ES,el-GR' }), undefined);
  assert.equal(check({ languages: 'xx-XX' })?.field, 'languages');
  assert.equal(check({ languages: 'es-ES,es-ES' })?.field, 'languages');
  const url = 'https://a.example/?sessionid=x';
  assert.equal(check({ languages: 'es-ES', singleGameUrl: url })?.field, 'languages');
});

test('UI-AC-41: expected stakes are amounts, and reach the scripts', () => {
  const check = (settings: object) => findProblem(project(), settings);
  assert.equal(check({ singleMinStake: '0.05', singleMaxStake: '50' }), undefined);
  for (const wrong of ['0', '-1', 'abc', '1,5', '0.001']) {
    assert.equal(check({ singleDefaultStake: wrong })?.field, 'singleDefaultStake', wrong);
  }
  assert.equal(buildEnv(project(), { singleMinStake: '0.05' }, {}).SINGLE_MIN_STAKE, '0.05');
});
