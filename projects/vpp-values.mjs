// Prints the values saved in VPP_PW_Automation. The first argument is its folder.
import { existsSync } from 'node:fs';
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
const environment = process.env.TEST_ENV;
const launcherUrls = Object.fromEntries(
  Object.entries(environments).map(([name, value]) => [name, clean(value.launcherUrl)]),
);

console.log(
  JSON.stringify({
    environment,
    launcherUrl: clean(process.env.LAUNCHER_URL || launcherUrls[environment] || ''),
    launcherUrls,
    playerId: player.id,
    currency: player.currency,
    jurisdiction: player.jurisdiction,
    balanceSymbol: player.balanceSymbol,
  }),
);
