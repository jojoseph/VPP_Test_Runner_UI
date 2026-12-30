// Prepares and starts the app. "Start Test Runner.cmd" runs this file.
// It uses only Node.js itself, because the packages may not be installed yet.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = import.meta.dirname;
const config = JSON.parse(readFileSync(path.join(root, 'projects/vpp.json'), 'utf8'));
const scripts = path.resolve(root, 'projects', config.folder);
const npm = path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');

function stop(message) {
  console.error(`\n${message}`);
  process.exit(1);
}

function run(about, folder, ...args) {
  console.log(`${about}...`);
  const { status, stdout, stderr } = spawnSync(process.execPath, args, {
    cwd: folder,
    encoding: 'utf8',
    maxBuffer: 50 * 1024 * 1024,
  });
  if (status === 0) return;
  console.error(`${stdout}\n${stderr}`.split('\n').slice(-25).join('\n'));
  stop(`${about}: this step failed. Check your internet access, then start again.`);
}

/** Compares the installed packages with the list, so nothing is downloaded without a reason. */
function isInstalled(folder) {
  const read = (file) => JSON.parse(readFileSync(path.join(folder, file), 'utf8')).packages;
  try {
    const installed = read('node_modules/.package-lock.json');
    return Object.entries(read('package-lock.json')).every(
      ([name, item]) => !name || item.optional || installed[name]?.version === item.version,
    );
  } catch {
    return false;
  }
}

function install(about, folder) {
  if (!isInstalled(folder)) run(about, folder, npm, 'ci', '--no-audit', '--no-fund');
}

if (Number(process.versions.node.split('.')[0]) < 26) {
  stop(`Node.js 26 or later is needed. This PC has ${process.version}.`);
}
if (!existsSync(path.join(scripts, 'package.json'))) {
  stop(`The test scripts were not found. Put them in ${scripts}`);
}

install('Installing the app', root);
const browserMark = path.join(scripts, 'node_modules', '.browser-mark');
install('Installing the test scripts', scripts);
if (!existsSync(browserMark)) {
  const cli = path.join(scripts, 'node_modules/@playwright/test/cli.js');
  run('Installing the test browser', scripts, cli, 'install', 'chromium');
  writeFileSync(browserMark, '');
}
run('Preparing the screens', root, npm, 'run', 'build');

if (process.platform === 'win32' && !process.argv.includes('--no-shortcut')) {
  // Paths travel as environment variables, so no character in them can change the command.
  const command = `
    $file = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Inspired Test Runner.lnk'
    # The app had another name before. Its shortcut is renamed, so there is only one.
    $old = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Test Runner.lnk'
    if ((Test-Path -LiteralPath $old) -and -not (Test-Path -LiteralPath $file)) {
      Rename-Item -LiteralPath $old -NewName 'Inspired Test Runner.lnk'
    }
    if (-not (Test-Path -LiteralPath $file)) {
      $link = (New-Object -ComObject WScript.Shell).CreateShortcut($file)
      $link.TargetPath = $env:RUNNER_TARGET
      $link.WorkingDirectory = $env:RUNNER_FOLDER
      $link.Save()
    }`;
  spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
    env: {
      ...process.env,
      RUNNER_TARGET: path.join(root, 'Start Test Runner.cmd'),
      RUNNER_FOLDER: root,
    },
    windowsHide: true,
  });
}

if (!process.argv.includes('--setup-only')) {
  const app = spawn(process.execPath, [path.join(root, 'src/main.ts'), '--open'], {
    cwd: root,
    stdio: 'inherit',
  });
  // Ctrl+C reaches the app as well, which then closes in the right order.
  process.on('SIGINT', () => {});
  app.on('exit', (code) => process.exit(code ?? 0));
}
