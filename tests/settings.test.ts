import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { Project } from '../src/project.ts';
import { redact } from '../src/redact.ts';
import { buildEnv, runOptions } from '../src/settings.ts';

function project(env = ''): Project {
  const folder = mkdtempSync(path.join(tmpdir(), 'runner-'));
  writeFileSync(path.join(folder, '.env'), env);
  return {
    name: 'Demo',
    folder,
    exclude: [],
    defaultEnvironment: 'qa',
    environments: ['qa', 'dev'],
    valuesScript: '',
    approvedOrigins: ['http://qa.example'],
    maxBrowsers: 2,
    pipelineUrl: '',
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
