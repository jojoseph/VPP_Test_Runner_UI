import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { crc32 } from 'node:zlib';
import { listTests } from '../src/catalogue.ts';
import type { Project } from '../src/project.ts';
import { recoverScripts } from '../src/recover.ts';
import { readScriptZip } from '../src/script-zip.ts';
import { Updater } from '../src/updater.ts';
import { copyProject, git, newFolder, newScript, packagesInto, sharedProject } from './helpers.ts';

const list = (project: Project) => listTests(project, { ...process.env, TEST_ENV: 'qa' });
const idsIn = async (project: Project) => (await list(project)).tests.map((item) => item.id);
const head = (folder: string) => git(folder, 'rev-parse', 'HEAD');

function updaterFor(project: Project, install = async (folder: string) => packagesInto(folder)) {
  const updater = new Updater({
    project,
    dataFolder: newFolder(),
    list,
    install,
    onChange: () => {},
    pause: () => {},
    resume: async () => {},
  });
  const finish = async () => {
    await updater.close();
    return updater.state.result!;
  };
  return { updater, finish };
}
async function getLatest(project: Project, install?: (folder: string) => Promise<void>) {
  const { updater, finish } = updaterFor(project, install);
  await updater.readInfo();
  updater.updateFromGit();
  return finish();
}

test('UI-AC-20: Get latest scripts brings new tests and keeps local files', async () => {
  const { shared, project } = sharedProject();
  writeFileSync(path.join(project.folder, '.env'), 'PLAYER_ID=7');
  assert.match((await getLatest(project)).message, /already have the latest/);

  newScript(shared, 'NEW_001');
  const result = await getLatest(project);
  assert.match(result.message, /1 new and 0 removed/);
  assert.ok((await idsIn(project)).includes('NEW_001'));
  assert.equal(head(project.folder), head(shared));
  assert.equal(readFileSync(path.join(project.folder, '.env'), 'utf8'), 'PLAYER_ID=7');
  assert.ok(!existsSync(`${project.folder}.update`));
});

test('Get latest scripts never overwrites work on this PC', async () => {
  const { shared, project } = sharedProject();
  newScript(shared, 'NEW_001');
  const before = head(project.folder);

  const config = path.join(project.folder, 'playwright.config.ts');
  const original = readFileSync(config, 'utf8');
  writeFileSync(config, `${original}// mine\n`);
  assert.match((await getLatest(project)).message, /changed the scripts on this PC/);
  assert.match(readFileSync(config, 'utf8'), /mine/);
  writeFileSync(config, original);

  // An uncommitted new file with the same name as an incoming one.
  const mine = path.join(project.folder, 'specs/NEW_001.spec.ts');
  writeFileSync(mine, '// mine');
  assert.equal((await getLatest(project)).ok, false);
  assert.equal(readFileSync(mine, 'utf8'), '// mine');
  assert.equal(head(project.folder), before);

  git(project.folder, 'add', '.');
  git(project.folder, 'commit', '-qm', 'mine');
  assert.match((await getLatest(project)).message, /commits that are not in/);
});

test('UI-AC-21: a broken new version leaves the old scripts working', async () => {
  const { shared, project } = sharedProject();
  const before = [head(project.folder), await idsIn(project)];
  writeFileSync(path.join(shared, 'specs/broken.spec.ts'), 'this is not code (');
  git(shared, 'add', '.');
  git(shared, 'commit', '-qm', 'broken');
  const result = await getLatest(project);
  assert.equal(result.ok, false);
  assert.match(result.message, /Your scripts were not changed/);
  assert.deepEqual([head(project.folder), await idsIn(project)], before);
});

test('UI-AC-21: packages are replaced only when the new ones are ready', async () => {
  const { shared, project } = sharedProject();
  const before = head(project.folder);
  writeFileSync(path.join(shared, 'package-lock.json'), '{"changed":true}');
  git(shared, 'commit', '-qam', 'packages');

  const failed = await getLatest(project, async () => {
    throw new Error('No internet.');
  });
  assert.match(failed.message, /No internet. Your scripts were not changed/);
  assert.equal(head(project.folder), before);
  assert.equal((await idsIn(project)).length, 8);

  let installed = 0;
  const result = await getLatest(project, async (folder) => {
    installed++;
    packagesInto(folder);
  });
  assert.equal(result.ok, true, result.message);
  assert.equal(installed, 1);
  assert.equal((await idsIn(project)).length, 8);
});

test('UI-AC-20: a zip from one PC installs on another', async () => {
  const { shared, project: mine } = sharedProject();
  writeFileSync(path.join(mine.folder, '.env'), 'SECRET=1');
  const { updater: sender } = updaterFor(mine);
  const old = await sender.createZip();
  newScript(shared, 'NEW_001');
  await getLatest(mine);
  const { name, content } = await sender.createZip();
  assert.match(name, /^Sample-scripts-[0-9a-f]{7,}$/);
  const { files } = await readScriptZip(content, 'fixture');
  assert.ok(![...files.keys()].some((file) => /^\.env$|node_modules/.test(file)));

  // A colleague without Git, who also has a .env file and an own change.
  const project = copyProject();
  packagesInto(project.folder);
  writeFileSync(path.join(project.folder, 'package-lock.json'), '{}');
  writeFileSync(path.join(project.folder, '.env'), 'PLAYER_ID=9');
  writeFileSync(path.join(project.folder, 'own-notes.txt'), 'keep');
  const { updater, finish } = updaterFor(project);
  await updater.updateFromZip(content);
  const result = await finish();
  assert.match(result.message, /1 new and 0 removed/);
  assert.ok((await idsIn(project)).includes('NEW_001'));
  assert.equal(readFileSync(path.join(project.folder, '.env'), 'utf8'), 'PLAYER_ID=9');
  assert.equal(
    readFileSync(path.join(`${project.folder}.previous`, 'own-notes.txt'), 'utf8'),
    'keep',
  );
  assert.equal(updater.info.version!.id, git(shared, 'log', '-1', '--format=%h'));

  assert.equal((await updater.checkZip(content)).older, false);
  await updater.updateFromZip(old.content);
  assert.equal((await finish()).ok, true);
  assert.ok(!(await idsIn(project)).includes('NEW_001'));

  // A folder that uses Git must not be replaced, because it may hold unshared commits.
  await assert.rejects(updaterFor(mine).updater.updateFromZip(content), /from Git/);
});

/** Writes a zip without the checks that a normal program makes. */
function rawZip(files: [name: string, content: string, mode?: number][]): Buffer {
  const body: Buffer[] = [];
  const index: Buffer[] = [];
  let offset = 0;
  for (const [name, text, mode = 0o100644] of files) {
    const data = Buffer.from(text);
    const fields = Buffer.alloc(26);
    fields.writeUInt16LE(20, 0);
    fields.writeUInt32LE(crc32(data), 10);
    fields.writeUInt32LE(data.length, 14);
    fields.writeUInt32LE(data.length, 18);
    fields.writeUInt16LE(Buffer.byteLength(name), 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04'), fields, Buffer.from(name), data]);
    const extra = Buffer.alloc(14);
    extra.writeUInt32LE((mode << 16) >>> 0, 6);
    extra.writeUInt32LE(offset, 10);
    index.push(
      Buffer.concat([
        Buffer.from('PK\x01\x02'),
        Buffer.from([20, 3]),
        fields,
        extra,
        Buffer.from(name),
      ]),
    );
    body.push(local);
    offset += local.length;
  }
  const directory = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...body, directory, end]);
}

test('a harmful or damaged zip is refused before anything is written', async () => {
  const good: [string, string][] = [
    ['package.json', '{"name":"fixture"}'],
    ['package-lock.json', '{}'],
    ['script-version.json', '{"id":"abcdef1","date":"2026-12-29T10:00:00Z"}'],
  ];
  assert.equal((await readScriptZip(rawZip(good), 'fixture')).files.size, 3);

  for (const bad of [
    ['../outside.txt', ''],
    ['specs/../../outside.txt', ''],
    ['/outside.txt', ''],
    ['C:/outside.txt', ''],
    ['specs\\..\\outside.txt', ''],
    ['specs/file.ts:hidden', ''],
    ['specs/nul.ts', ''],
    ['PACKAGE.json', '{}'],
    ['link', '../outside', 0o120777],
    ['.env', 'SECRET=1'],
    ['.git/config', ''],
    ['node_modules/a/index.js', ''],
  ] as [string, string, number?][]) {
    await assert.rejects(readScriptZip(rawZip([...good, bad]), 'fixture'), /zip/, bad[0]);
  }
  await assert.rejects(readScriptZip(rawZip(good), 'other'), /another automation project/);
  await assert.rejects(readScriptZip(rawZip(good.slice(0, 2)), 'fixture'), /damaged/);
  await assert.rejects(readScriptZip(Buffer.from('not a zip'), 'fixture'), /damaged/);
});

test('scripts are repaired after the PC stopped while folders were moved', () => {
  const folder = path.join(newFolder(), 'scripts');
  mkdirSync(path.join(folder, 'node_modules'), { recursive: true });
  mkdirSync(path.join(`${folder}.update`, 'new'), { recursive: true });
  renameSync(path.join(folder, 'node_modules'), path.join(`${folder}.update`, 'new/node_modules'));
  renameSync(folder, `${folder}.previous`);
  recoverScripts(folder);
  assert.ok(existsSync(path.join(folder, 'node_modules')));

  renameSync(path.join(folder, 'node_modules'), path.join(`${folder}.update`, 'old-packages'));
  recoverScripts(folder);
  assert.ok(existsSync(path.join(folder, 'node_modules')));
});

test('removing a work folder never follows the link to the packages', async () => {
  const { shared, project } = sharedProject();
  const real = path.join(newFolder(), 'packages');
  mkdirSync(real);
  writeFileSync(path.join(real, 'keep.txt'), 'keep');
  const work = path.join(`${project.folder}.update`, 'new');
  mkdirSync(work, { recursive: true });
  symlinkSync(real, path.join(work, 'node_modules'), 'junction');
  newScript(shared, 'NEW_001');
  assert.equal((await getLatest(project)).ok, true);
  assert.ok(existsSync(path.join(real, 'keep.txt')));
  unlinkSync(path.join(project.folder, 'node_modules'));
});
