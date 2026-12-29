// Makes one zip with the app and the test scripts, for a new PC. Run "npm run package".
// Uses only committed files, so .env, results and suites are never included.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { loadProject } from '../src/project.ts';
import { versionFile } from '../src/script-zip.ts';

const root = path.resolve(import.meta.dirname, '..');
const { folder } = loadProject(path.join(root, 'projects/vpp.json'));
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

for (const cwd of [root, folder]) {
  if (git(cwd, 'status', '--porcelain')) {
    console.log(
      `Note: ${path.basename(cwd)} has changes that are not committed. They are left out.`,
    );
  }
}
const [id, date] = git(folder, 'log', '-1', '--format=%h %cI').split(' ');
const target = path.join(root, 'package');
const work = path.join(target, 'Test-Runner');
rmSync(target, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

const tar = path.join(process.env.SystemRoot ?? 'C:/Windows', 'System32/tar.exe');
for (const [cwd, extra] of [
  [root, []],
  [folder, [`--add-virtual-file=${versionFile}:${JSON.stringify({ id, date })}`]],
] as [string, string[]][]) {
  const file = path.join(target, 'part.tar');
  const into = path.join(work, path.basename(cwd));
  mkdirSync(into);
  execFileSync('git', ['archive', '--format=tar', '-o', file, ...extra, 'HEAD'], { cwd });
  execFileSync(tar, ['-xf', file, '-C', into]);
  rmSync(file);
}
const zip = path.join(target, `Test-Runner-${id}.zip`);
execFileSync(tar, ['-a', '-cf', zip, '-C', target, 'Test-Runner']);
rmSync(work, { recursive: true });
console.log(`${zip} (${Math.round(statSync(zip).size / 1024)} KB)`);
