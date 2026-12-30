import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { listTests, type Catalogue } from '../src/catalogue.ts';
import type { Project } from '../src/project.ts';
import { runTests } from '../src/runner.ts';

const project: Project = {
  name: 'Fixture',
  folder: path.join(import.meta.dirname, 'fixture'),
  exclude: ['framework/'],
  defaultEnvironment: 'qa',
  environments: ['qa'],
  languages: [
    { code: 'es-ES', name: 'Spanish (Spain)' },
    { code: 'el-GR', name: 'Greek' },
  ],
  valuesScript: '',
  approvedOrigins: [],
  maxBrowsers: 2,
  maxTabs: 3,
  gameDomains: [],
  pipelineUrl: '',
  share: [],
  watch: ['specs'],
};
const newFolder = () => mkdtempSync(path.join(tmpdir(), 'runner-'));
let catalogue: Catalogue;

before(async () => {
  catalogue = await listTests(project, { ...process.env, TEST_ENV: 'qa' });
});

const run = (ids: string[], extra = {}) =>
  runTests({ project, catalogue, ids, settings: {}, dataFolder: newFolder(), ...extra });

test('real Playwright output is listed, without framework tests', () => {
  assert.equal(catalogue.tests.length, 8);
  assert.equal(catalogue.tests.at(-1)!.id, 'DEMO_1000');
  assert.equal(catalogue.tests[0].area, 'Sample area');
  assert.equal(catalogue.problems.length, 1);
});

test('UI-AC-08, UI-AC-10, UI-AC-14: runs exactly the selection and reports it', async () => {
  const dataFolder = newFolder();
  const ids = ['DEMO_001', 'DEMO_002', 'DEMO_003', 'DEMO_004', 'DEMO_1000'];
  const result = await run(ids, { dataFolder, settings: { retries: 1 } });
  assert.equal(result.state, 'finished');
  assert.deepEqual(
    result.tests.map((t) => `${t.id} ${t.status}`),
    [
      'DEMO_001 passed',
      'DEMO_002 failed',
      'DEMO_003 skipped',
      'DEMO_004 flaky',
      'DEMO_1000 passed',
    ],
  );
  assert.equal(result.browsers, 1);
  const saved = JSON.stringify(result);
  assert.match(saved, /link removed/);
  assert.doesNotMatch(saved, /secret-value/);
});

test('settings reach the scripts', async () => {
  const result = await run(['DEMO_006'], { settings: { environment: 'qa', playerId: '42' } });
  assert.equal(result.counts.passed, 1);
});

test('a missing test stops the run before it starts', async () => {
  await assert.rejects(run(['DEMO_001', 'DEMO_999']), /DEMO_999/);
  await assert.rejects(run([]), /at least one/);

  const stale = structuredClone(catalogue);
  stale.tests[0].listLine += ' renamed';
  await assert.rejects(
    run(['DEMO_001', 'DEMO_003'], { catalogue: stale }),
    /cannot find: DEMO_001/,
  );
});

test('stopping a run ends its programs, and only one run is allowed at a time', async () => {
  const dataFolder = newFolder();
  const pidFile = path.join(dataFolder, 'child.pid');
  process.env.CHILD_PID_FILE = pidFile;
  const controller = new AbortController();
  const running = run(['DEMO_005', 'DEMO_006'], { dataFolder, signal: controller.signal });
  for (let i = 0; i < 100 && !existsSync(pidFile); i++) await sleep(100);
  await assert.rejects(run(['DEMO_001'], { dataFolder }), /already in progress/);

  controller.abort();
  const result = await running;
  assert.equal(result.state, 'stopped');
  assert.equal(result.counts['not run'], 2);
  await sleep(300);
  assert.throws(() => process.kill(Number(readFileSync(pidFile, 'utf8')), 0));
});

test('a lock left by a closed app does not block a new run', async () => {
  const dataFolder = newFolder();
  writeFileSync(path.join(dataFolder, 'run.lock'), '999999999');
  assert.equal((await run(['DEMO_001'], { dataFolder })).state, 'finished');
});
