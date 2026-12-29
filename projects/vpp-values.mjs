// Prints the environments and values saved in VPP_PW_Automation.
// Arguments: its folder, and the environment to use when the saved one is missing or unknown.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const folder = process.argv[2];
const envFile = path.join(folder, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const load = (file) => import(pathToFileURL(path.join(folder, file)).href);
const { environments } = await load('environments/index.ts');
const { player } = await load('test-data/player.ts');

// The part after ? can hold a launch token.
const clean = (url) => url.split(/[?#]/)[0];
const environment = [process.env.TEST_ENV, process.argv[3]].find(
  (name) => name && Object.hasOwn(environments, name),
);
const launcherUrls = Object.fromEntries(
  Object.entries(environments).map(([name, value]) => [name, clean(value.launcherUrl)]),
);

const modulesFile = path.join(folder, 'tests/modules.json');
const modules = existsSync(modulesFile) ? JSON.parse(readFileSync(modulesFile, 'utf8')) : {};

console.log(
  JSON.stringify({
    environment,
    launcherUrl: clean(process.env.LAUNCHER_URL || launcherUrls[environment] || ''),
    launcherUrls,
    modules,
    playerId: player.id,
    currency: player.currency,
    jurisdiction: player.jurisdiction,
    balanceSymbol: player.balanceSymbol,
  }),
);
