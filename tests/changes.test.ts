import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { listTests } from '../src/catalogue.ts';
import {
  changesFileType,
  mergeJson,
  planChanges,
  readChangesFile,
  refuseSecrets,
  type ChangesFile,
} from '../src/changes.ts';
import type { Project } from '../src/project.ts';
import { Updater } from '../src/updater.ts';
import { git, newFolder, packagesInto, sharedProject } from './helpers.ts';

const list = (project: Project) => listTests(project, { ...process.env, TEST_ENV: 'qa' });
const spec = (id: string) =>
  `import { test } from '@playwright/test';\ntest('${id}: made by a QA', () => {});\n`;

/** Two PCs with the same scripts from Git. */
function twoPcs() {
  const { shared, project: mine } = sharedProject();
  const folder = path.join(newFolder(), 'scripts');
  git(shared, 'clone', '-q', shared, folder);
  packagesInto(folder);
  return { mine, theirs: { ...mine, folder } };
}
function updaterFor(project: Project, dataFolder = newFolder()) {
  const updater = new Updater({
    project,
    dataFolder,
    list,
    onChange: () => {},
    pause: () => {},
    resume: async () => {},
  });
  const add = async (changes: ChangesFile, clash: 'mine' | 'theirs' = 'mine') => {
    updater.addChanges(changes, clash, () => '');
    await updater.close();
    return updater.state.result!;
  };
  return { updater, add };
}
async function share(project: Project): Promise<ChangesFile> {
  const { updater } = updaterFor(project);
  const { files } = await updater.readChanges();
  const created = new Date().toISOString();
  return {
    type: changesFileType,
    version: 1,
    project: updater.projectId(),
    created,
    files,
    suites: [],
  };
}
const write = (project: Project, name: string, text: string) => {
  mkdirSync(path.dirname(path.join(project.folder, name)), { recursive: true });
  writeFileSync(path.join(project.folder, name), text);
};
const read = (project: Project, name: string) =>
  readFileSync(path.join(project.folder, name), 'utf8');

test('UI-AC-43, UI-AC-44: new tests of a colleague are added next to my own, and can be undone', async () => {
  const { mine, theirs } = twoPcs();
  write(theirs, 'specs/their.spec.ts', spec('THEIR_001'));
  write(theirs, 'notes.txt', 'Not in a shared folder');
  write(mine, 'specs/my.spec.ts', spec('MY_001'));
  const changes = await share(theirs);
  assert.deepEqual(
    changes.files.map((file) => file.path),
    ['specs/their.spec.ts'],
  );

  const { updater, add } = updaterFor(mine);
  const result = await add(changes);
  assert.match(result.message, /Added 1 file\. New tests: THEIR_001\./);
  const ids = (await list(mine)).tests.map((item) => item.id);
  assert.ok(ids.includes('THEIR_001') && ids.includes('MY_001'));
  assert.ok(!existsSync(`${mine.folder}.update`));
  assert.match((await add(changes)).message, /already have these scripts/);

  // Work that was done after the import is never thrown away.
  write(mine, 'specs/their.spec.ts', spec('THEIR_002'));
  updater.undoChanges();
  await updater.close();
  assert.match(updater.state.result!.message, /was changed after it was added/);
  write(mine, 'specs/their.spec.ts', spec('THEIR_001'));
  updater.undoChanges();
  await updater.close();
  assert.equal(updater.state.result!.ok, true);
  assert.ok(!existsSync(path.join(mine.folder, 'specs/their.spec.ts')));
  assert.ok(existsSync(path.join(mine.folder, 'specs/my.spec.ts')));
  assert.equal(updater.canUndo, undefined);
});

test('UI-AC-44: a file that both changed is joined, and the same lines are a choice', async () => {
  const { mine, theirs } = twoPcs();
  const name = 'specs/sample-area.spec.ts';
  const original = read(mine, name);
  write(theirs, name, `// theirs\n${original}`);
  write(mine, name, `${original}// mine\n`);
  let [plan] = await planChanges(mine.folder, (await share(theirs)).files);
  assert.equal(plan.state, 'merged');
  assert.equal(plan.content, `// theirs\n${original}// mine\n`);

  write(mine, name, `// mine\n${original}`);
  const changes = await share(theirs);
  [plan] = await planChanges(mine.folder, changes.files);
  assert.equal(plan.state, 'clash');
  await updaterFor(mine).add(changes, 'mine');
  assert.match(read(mine, name), /^\/\/ mine/);
  await updaterFor(mine).add(changes, 'theirs');
  assert.match(read(mine, name), /^\/\/ theirs/);
});

test('UI-AC-44: two QAs can add to the same list of a JSON file', () => {
  const base = { a: 1, list: [{ id: 1 }] };
  const mine = { a: 1, mine: 2, list: [{ id: 1 }, { id: 2 }] };
  const theirs = { a: 5, theirs: 3, list: [{ id: 1 }, { id: 3 }] };
  assert.deepEqual(mergeJson(mine, base, theirs), {
    a: 5,
    mine: 2,
    list: [{ id: 1 }, { id: 2 }, { id: 3 }],
    theirs: 3,
  });
  assert.throws(() => mergeJson({ a: 2 }, { a: 1 }, { a: 3 }));
});

test('UI-AC-45: changes that do not work are refused, and nothing is changed', async () => {
  const { mine, theirs } = twoPcs();
  write(mine, 'specs/my.spec.ts', spec('SAME_001'));
  write(theirs, 'specs/their.spec.ts', spec('SAME_001'));
  let result = await updaterFor(mine).add(await share(theirs));
  assert.match(result.message, /SAME_001 is used more than once.*were not changed/);
  assert.ok(!existsSync(path.join(mine.folder, 'specs/their.spec.ts')));

  // A file that the tests need was not ticked.
  write(theirs, 'specs/their.spec.ts', `import './missing.ts';\n${spec('THEIR_001')}`);
  result = await updaterFor(mine).add(await share(theirs));
  assert.equal(result.ok, false);
  assert.ok(!existsSync(path.join(mine.folder, 'specs/their.spec.ts')));
});

test('UI-AC-45: a file with a secret, or for another place, is refused', async () => {
  const { mine } = twoPcs();
  const secret = 'launchToken=1a2b3c4d-1111-2222-3333-444455556666';
  assert.throws(() => refuseSecrets([{ path: 'specs/a.ts', content: secret }]), /launch token/);
  refuseSecrets([
    { path: 'specs/a.ts', content: 'sessionid=00000000-0000-0000-0000-000000000000' },
  ]);

  const good = await share(mine);
  const file = (changes: object) => JSON.stringify({ ...good, ...changes });
  const check = (text: string) => () => readChangesFile(mine, good.project, text);
  const one = (name: string) => file({ files: [{ path: name, content: '' }] });
  check(one('specs/a.spec.ts'))();
  for (const name of ['../a.ts', 'specs/../../a.ts', 'package.json', '.env', 'specs/.env/../b']) {
    assert.throws(check(one(name)), /damaged/, name);
  }
  assert.throws(check(file({ project: 'other', files: [] })), /another automation project/);
  assert.throws(check(file({ version: 2 })), /newer version/);
  assert.throws(check('{"type":"test-runner-suites"}'), /does not hold test changes/);
});

test('UI-AC-43: a PC without Git compares with the zip that was installed', async () => {
  const { mine: source, theirs } = twoPcs();
  const from = updaterFor(source).updater;
  const { content } = await from.createZip();
  rmSync(path.join(theirs.folder, '.git'), { recursive: true, force: true });
  const { updater } = updaterFor(theirs);
  await updater.readInfo();
  await updater.updateFromZip(content);
  await updater.close();
  assert.equal(updater.state.result!.ok, true, updater.state.result!.message);
  assert.deepEqual((await updater.readChanges()).files, []);
  assert.equal(updater.info.edited, false);

  write(theirs, 'specs/their.spec.ts', spec('THEIR_001'));
  await updater.readInfo();
  assert.equal(updater.info.edited, true);
  assert.deepEqual(
    (await updater.readChanges()).files.map((file) => [file.path, file.base]),
    [['specs/their.spec.ts', undefined]],
  );
});
