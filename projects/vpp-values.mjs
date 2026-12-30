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
const { player, singlePlayer = {}, singleGame = {} } = await load('test-data/player.ts');

// The part after ? can hold a launch token.
const clean = (url) => url.split(/[?#]/)[0];
const environment = [process.env.TEST_ENV, process.argv[3]].find(
  (name) => name && Object.hasOwn(environments, name),
);
const launcherUrls = Object.fromEntries(
  Object.entries(environments).map(([name, value]) => [name, clean(value.launcherUrl)]),
);

const walletUrls = Object.fromEntries(
  Object.entries(environments).map(([name, value]) => [name, clean(value.walletUrl ?? '')]),
);

const modulesFile = path.join(folder, 'tests/modules.json');
const modules = existsSync(modulesFile) ? JSON.parse(readFileSync(modulesFile, 'utf8')) : {};

const languagesFile = path.join(folder, 'test-data/languages.json');
const languages = existsSync(languagesFile) ? JSON.parse(readFileSync(languagesFile, 'utf8')) : [];

// The stakes that GAME RULES of a single game must show.
const rulesFile = path.join(folder, 'test-data/game-rules.json');
const rules = existsSync(rulesFile) ? JSON.parse(readFileSync(rulesFile, 'utf8')) : {};
const stakes = (rules[environment] ?? rules.default)?.stakes ?? {};
const stake = (name, value) => process.env[name] || value?.toFixed(2);

console.log(
  JSON.stringify({
    environment,
    launcherUrl: clean(process.env.LAUNCHER_URL || launcherUrls[environment] || ''),
    launcherUrls,
    walletUrl: clean(process.env.WALLET_URL || walletUrls[environment] || ''),
    walletUrls,
    modules,
    languages,
    playerId: player.id,
    currency: player.currency,
    jurisdiction: player.jurisdiction,
    balanceSymbol: player.balanceSymbol,
    singlePlayerId: singlePlayer.id,
    singleCurrency: singlePlayer.currency,
    singleCountry: singlePlayer.country,
    singleGameId: singleGame.gameId,
    singleOperatorId: singleGame.operatorId,
    singleDevice: singleGame.device,
    singleMinStake: stake('SINGLE_MIN_STAKE', stakes.min),
    singleMaxStake: stake('SINGLE_MAX_STAKE', stakes.max),
    singleDefaultStake: stake('SINGLE_DEFAULT_STAKE', stakes.default),
  }),
);
