// Command-line proof. The desktop UI will call the same functions.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { listTests, type SuiteName } from './catalogue.ts';
import { loadProject } from './project.ts';
import { runTests } from './runner.ts';
import { readSavedValues } from './saved-values.ts';
import { ResultStore } from './result-store.ts';
import { keyOf, noSuite } from './results.ts';
import { buildEnv } from './settings.ts';
import type { Settings } from './settings-rules.ts';

const usage = `Usage:
  npm run runner -- list
  npm run runner -- run --ids GAME_001,GAME_002
  npm run runner -- run --suite smoke

Optional: --environment --url --player --currency --jurisdiction --symbol --browsers --tabs --retries --headed
Languages: --languages es-ES,el-GR
Full game URLs: --multi-url --single-url`;

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      ids: { type: 'string' },
      suite: { type: 'string' },
      environment: { type: 'string' },
      url: { type: 'string' },
      player: { type: 'string' },
      currency: { type: 'string' },
      jurisdiction: { type: 'string' },
      symbol: { type: 'string' },
      browsers: { type: 'string' },
      retries: { type: 'string' },
      tabs: { type: 'string' },
      languages: { type: 'string' },
      'multi-url': { type: 'string' },
      'single-url': { type: 'string' },
      headed: { type: 'boolean' },
    },
  });
  const [command] = positionals;
  if (command !== 'list' && command !== 'run') return console.log(usage);

  const settings: Settings = {
    environment: values.environment,
    launcherUrl: values.url,
    playerId: values.player,
    currency: values.currency,
    jurisdiction: values.jurisdiction,
    balanceSymbol: values.symbol,
    browsers: values.browsers === undefined ? undefined : Number(values.browsers),
    retries: values.retries === undefined ? undefined : Number(values.retries),
    tabs: values.tabs === undefined ? undefined : Number(values.tabs),
    languages: values.languages,
    multiGameUrl: values['multi-url'],
    singleGameUrl: values['single-url'],
    headed: values.headed,
  };
  const root = fileURLToPath(new URL('..', import.meta.url));
  const project = loadProject(`${root}projects/vpp.json`);
  const savedValues = await readSavedValues(project);
  const catalogue = await listTests(project, buildEnv(project, settings));

  if (command === 'list') {
    for (const test of catalogue.tests) {
      console.log(`${test.id}  ${test.suites.at(-1)!.padEnd(10)}  ${test.area}: ${test.title}`);
    }
    for (const suite of ['regression', 'sanity', 'smoke'] as SuiteName[]) {
      console.log(`${suite}: ${catalogue.tests.filter((t) => t.suites.includes(suite)).length}`);
    }
    for (const problem of catalogue.problems) console.log(`Problem: ${problem}`);
    return;
  }

  if (!values.ids === !values.suite) throw new Error('Give either --ids or --suite.');
  const ids = values.ids
    ? values.ids.split(',').map((id) => id.trim())
    : catalogue.tests.filter((t) => t.suites.includes(values.suite as SuiteName)).map((t) => t.id);

  const controller = new AbortController();
  process.once('SIGINT', () => controller.abort());
  const result = await runTests({
    project,
    catalogue,
    ids,
    settings,
    dataFolder: `${root}data`,
    signal: controller.signal,
    onEvent: (event) => {
      if (event.type === 'begin') {
        console.log(`Running ${event.ids.length} tests, browsers: ${event.browsers}`);
      }
      if (event.type === 'test') {
        console.log(`  ${keyOf(event)} ${event.outcome} ${event.seconds.toFixed(1)}s`);
      }
    },
  });
  const environment = settings.environment ?? savedValues.environment;
  new ResultStore(`${root}data`).save(noSuite, result, catalogue.tests, settings, environment);
  const counts = Object.entries(result.counts).map(([status, count]) => `${count} ${status}`);
  console.log(`Run ${result.state} in ${result.seconds.toFixed(0)}s: ${counts.join(', ')}`);
  for (const error of result.errors) console.log(error);
  if (result.state !== 'finished' || result.counts.failed) process.exitCode = 1;
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
