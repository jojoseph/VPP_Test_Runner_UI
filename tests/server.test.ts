import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import path from 'node:path';
import { after, before, test } from 'node:test';
import type { Catalogue } from '../src/catalogue.ts';
import type { AppState } from '../src/server.ts';
import { writeSuiteFile } from '../src/suite-file.ts';
import { openApp, sampleCatalogue, until } from './helpers.ts';

let app: Awaited<ReturnType<typeof openApp>>;
let catalogue: Catalogue = sampleCatalogue(3);
let token = '';

const state = async () => (await (await fetch(`${app.address}/api/state`)).json()) as AppState;
async function send(method: string, url: string, body: unknown = {}, headers = {}) {
  const response = await fetch(`${app.address}/api/${url}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Origin: app.address,
      'X-Token': token,
      ...headers,
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

before(async () => {
  app = await openApp(async () => {
    if (!catalogue.tests.length) throw new Error('A script has an error.');
    return catalogue;
  });
  await until(async () => !(await state()).loading, 'first list');
  token = (await state()).token;
});
after(() => app.close());

test('only this app’s own page is accepted', async () => {
  const suite = { name: 'Blocked', ids: ['CASE_001'] };
  assert.equal((await send('POST', 'suites', suite, { 'X-Token': 'wrong' })).status, 403);
  assert.equal((await send('POST', 'suites', suite, { Origin: 'http://evil.com' })).status, 403);
  const status = await new Promise((resolve) => {
    request(`${app.address}/api/state`, { headers: { Host: 'evil.com' } }, (response) =>
      resolve(response.statusCode),
    ).end();
  });
  assert.equal(status, 403);
  assert.equal((await state()).suites.length, 0);
});

test('UI-AC-16: suites are saved, changed and deleted', async () => {
  const settings = { playerId: '42' };
  const { body: suite } = await send('POST', 'suites', {
    name: ' Daily ',
    ids: ['CASE_001', 'CASE_001', 'CASE_002'],
    settings,
  });
  assert.equal(suite.name, 'Daily');
  assert.deepEqual(suite.ids, ['CASE_001', 'CASE_002']);

  const same = await send('POST', 'suites', { name: 'DAILY', ids: ['CASE_001'] });
  assert.match(same.body.message, /already has this name/);

  await send('PUT', `suites/${suite.id}`, { ids: ['CASE_003'] });
  const saved = JSON.parse(readFileSync(path.join(app.dataFolder, 'suites.json'), 'utf8'));
  assert.deepEqual(saved, [{ id: suite.id, name: 'Daily', ids: ['CASE_003'], settings }]);

  await send('DELETE', `suites/${suite.id}`);
  assert.equal((await state()).suites.length, 0);
  assert.equal((await send('PUT', `suites/${suite.id}`, {})).status, 400);
});

test('UI-AC-03: unusable suites and unapproved URLs are refused', async () => {
  for (const suite of [
    { name: '', ids: ['CASE_001'] },
    { name: 'x'.repeat(61), ids: ['CASE_001'] },
    { name: 'A', ids: [] },
    { name: 'A', ids: ['../../file'] },
    { name: 'A', ids: ['CASE_001'], settings: { launcherUrl: 'http://evil.com' } },
    { name: 'A', ids: ['CASE_001'], settings: { NODE_OPTIONS: '--import=x' } },
    { name: 'A', ids: ['CASE_001'], settings: { browsers: 9 } },
  ]) {
    assert.equal((await send('POST', 'suites', suite)).status, 400, JSON.stringify(suite));
  }
});

test('UI-AC-17: a file from a colleague is checked, then imported', async () => {
  const { body: mine } = await send('POST', 'suites', { name: 'Shared', ids: ['CASE_001'] });
  const text = writeSuiteFile([
    { name: 'shared', ids: ['CASE_002', 'CASE_900'], settings: { retries: 1 } },
    { name: 'Other', ids: ['CASE_003'], settings: {} },
  ]);
  const { body: check } = await send('POST', 'suites/check', { text });
  assert.deepEqual(check.missing, ['CASE_900']);
  assert.deepEqual(check.clashes, ['shared']);
  assert.equal((await state()).suites.length, 1);

  await send('POST', 'suites/import', { text, clash: 'both' });
  assert.deepEqual(
    (await state()).suites.map((suite) => suite.name),
    ['Shared', 'shared (2)', 'Other'],
  );
  await send('POST', 'suites/import', { text, clash: 'replace' });
  const suites = (await state()).suites;
  assert.equal(suites.length, 3);
  assert.equal(suites[0].id, mine.id);
  assert.deepEqual(suites[0].ids, ['CASE_002', 'CASE_900']);
});

test('UI-AC-18: a damaged file changes nothing', async () => {
  const before = (await state()).suites;
  const good = { name: 'Good', tests: { ids: ['CASE_001'] }, settings: {} };
  const file = (version: number, suites: unknown) =>
    JSON.stringify({ type: 'test-runner-suites', version, suites });
  for (const text of [
    'not json',
    'null',
    '{}',
    file(2, [good]),
    file(1, []),
    file(1, [good, null]),
    file(1, [good, { ...good, name: 'good' }]),
    file(1, [good, { ...good, name: 'Bad', settings: { launcherUrl: 'http://evil.com' } }]),
  ]) {
    assert.equal((await send('POST', 'suites/import', { text })).status, 400, text);
  }
  assert.deepEqual((await state()).suites, before);
});

test('UI-AC-06: a changed script refreshes the list, and an error keeps the last one', async () => {
  const change = () => writeFileSync(path.join(app.project.folder, 'specs/new.spec.ts'), '// new');
  catalogue = sampleCatalogue(4);
  change();
  await until(async () => (await state()).newIds.length === 1, 'new test');
  assert.deepEqual((await state()).newIds, ['CASE_004']);

  catalogue = { tests: [], problems: [] };
  rmSync(path.join(app.project.folder, 'specs/new.spec.ts'));
  await until(async () => (await state()).catalogueError, 'error');
  assert.equal((await state()).catalogue.tests.length, 4);
});

test('runs and results accept only known tests, settings and places', async () => {
  for (const body of [
    { ids: [] },
    { ids: ['CASE_001'], settings: { environment: 'live' } },
    { ids: ['CASE_001'], suiteId: 'unknown' },
  ]) {
    assert.equal((await send('POST', 'runs', body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await fetch(`${app.address}/api/results/none`)).status, 400);
  assert.equal((await fetch(`${app.address}/api/results/..%2Fsuites`)).status, 400);
  assert.equal((await send('POST', 'runs', { ids: ['CASE_999'] })).status, 200);
  await until(async () => (await state()).runError, 'reason');
  assert.match((await state()).runError!.message, /CASE_999/);
});
