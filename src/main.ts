// Starts the app. Used by "npm start".
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { appName } from './app-name.ts';
import { listTests } from './catalogue.ts';
import { projectBrowser } from './pdf.ts';
import { loadProject } from './project.ts';
import { readSavedValues } from './saved-values.ts';
import { startServer } from './server.ts';
import { buildEnv } from './settings.ts';

const port = 4780;
const address = `http://127.0.0.1:${port}/`;
const root = path.resolve(import.meta.dirname, '..');
const open = () => {
  if (!process.argv.includes('--open') || process.platform !== 'win32') return;
  spawn('explorer.exe', [address], { detached: true, stdio: 'ignore' }).unref();
};

try {
  const webFolder = path.join(root, 'dist');
  if (!existsSync(path.join(webFolder, 'index.html'))) {
    throw new Error('The screens are not built yet. Run "npm run build" first.');
  }
  const project = loadProject(path.join(root, 'projects', 'vpp.json'));
  const app = await startServer({
    project,
    dataFolder: path.join(root, 'data'),
    webFolder,
    port,
    list: async (target) => {
      await readSavedValues(target);
      return listTests(target, buildEnv(target, {}));
    },
    readValues: () => readSavedValues(project),
    browser: () => projectBrowser(project),
  });
  // Closing the app or its window also stops a run and its browsers.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.once(signal, () => void app.close().then(() => process.exit(0)));
  }
  console.log(`${appName} is open at ${address}\nPress Ctrl+C to close it.`);
  open();
} catch (error) {
  if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') {
    console.log(`${appName} may already be running. Opening ${address}`);
    open();
  } else {
    console.error((error as Error).message);
  }
  process.exitCode = 1;
}
