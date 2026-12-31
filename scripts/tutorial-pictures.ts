// Takes the pictures for tutorialUI.md in the AutomatioFW folder. Run "npm run pictures".
// Uses the real test names, but sample settings and results. It never contacts QA.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { listTests } from '../src/catalogue.ts';
import type { MoneyRow, TestDetails } from '../src/details.ts';
import { loadProject } from '../src/project.ts';
import { newDetails, ResultStore } from '../src/result-store.ts';
import { keyOf, pictureFile, summarise } from '../src/results.ts';
import type { RunEvent } from '../src/reporter.ts';
import { readSavedValues } from '../src/saved-values.ts';
import { buildEnv } from '../src/settings.ts';
import { SuiteStore } from '../src/suites.ts';
import { copyProject, git, newFolder, openApp } from '../tests/helpers.ts';

const root = path.resolve(import.meta.dirname, '..');
const target = path.resolve(root, '../AutomatioFW/tutorialUI-pictures');
const vpp = loadProject(path.join(root, 'projects/vpp.json'));
await readSavedValues(vpp);
const catalogue = await listTests(vpp, buildEnv(vpp, {}));
const ids = catalogue.tests.map((test) => test.id);

const dataFolder = newFolder();
const project = copyProject();
project.languages = vpp.languages;
git(project.folder, 'init', '-q', '-b', 'main');
git(project.folder, 'add', '.');
git(project.folder, 'commit', '-qm', 'sample');
const suites = new SuiteStore(project, dataFolder);
const daily = suites.add({
  name: 'Daily launch check',
  ids,
  settings: { retries: 1, languages: 'en-GB,es-ES' },
});
suites.add({ name: 'Quick check', ids: ids.slice(0, 2), settings: {} });

const languages = ['en-GB', 'es-ES'];
const broken = 'API_014';
const brokenKey = `${broken}@es-ES`;
const outcomes: Record<string, 'unexpected' | 'flaky' | 'skipped'> = {
  [brokenKey]: 'unexpected',
  'GAME_008@en-GB': 'flaky',
  'GAME_012@es-ES': 'skipped',
};
const inEach = languages.flatMap((language) => ids.map((id) => ({ id, language })));
const events = inEach.map(({ id, language }): RunEvent => {
  const outcome = outcomes[keyOf({ id, language })] ?? 'expected';
  const error =
    outcome === 'unexpected'
      ? 'Error: Calls were sent with empty or undefined values\n\nBet history: The parameter "playerUid" is undefined'
      : undefined;
  return { type: 'test', id, language, outcome, interrupted: false, seconds: 20, error };
});
// Three bets on one match, so that one of them wins.
const money = (
  [
    ['New Zealand', '3.60', 3.6, 'Won', 3.6],
    ['Draw', '3.00', 3, 'Lost', 0],
    ['Canada', '2.10', 2.1, 'Lost', 0],
  ] as const
).map(([selection, price, payout, state, paid]): MoneyRow => ({
  id: 'SINGLE_013',
  game: 'Soccer',
  event: 'New Zealand vs Canada',
  market: 'Match Result',
  selection,
  price,
  symbol: '$',
  stake: 1,
  payout,
  shown: payout,
  before: 100,
  afterBet: 97,
  state,
  paid,
  afterResult: 100.6,
  history: 'Right',
  problems: [],
}));
const details: TestDetails = {
  steps: [
    {
      title: 'Create a launch link',
      seconds: 4,
      failed: false,
    },
    { title: 'Open the launch link', seconds: 5, failed: false },
    { title: 'Check that the balance is shown', seconds: 0.4, failed: false, level: 1 },
    { title: 'Choose a later event', seconds: 1, failed: false },
    { title: 'Choose the event at 07:36 PM', seconds: 0, failed: false, level: 1 },
    { title: 'Open the bet history', seconds: 1, failed: false },
    { title: 'Check: Calls were sent with empty or undefined values', seconds: 1, failed: true },
  ],
  notes: [],
  calls: [
    {
      kind: 'HTTP',
      name: 'Bet history',
      about: 'Loads the bets of the player',
      method: 'GET',
      url: 'http://game.example/bet-history',
      params: { playerUid: 'undefined', limit: '20' },
      status: 400,
      statusText: 'Bad Request',
      response: '{"message":"Unknown player"}',
      requestHeaders: { accept: 'application/json' },
      responseHeaders: { 'content-type': 'application/json' },
      ms: 84,
      timing: { connect: 12, wait: 68, download: 4 },
      size: 28,
      at: 2,
      problems: ['The server answered 400', 'The parameter "playerUid" is undefined'],
    },
  ],
  console: [],
  pages: ['http://game.example/'],
  pictures: ['The place of the error'],
  leftOut: 0,
};
mkdirSync(path.join(dataFolder, newDetails), { recursive: true });
writeFileSync(path.join(dataFolder, newDetails, `${brokenKey}.json`), JSON.stringify(details));
const browser = await chromium.launch();
// A sample game, so that the tutorial shows no real player.
const game = await browser.newPage({ viewport: { width: 640, height: 230 } });
await game.setContent(`<body style="margin:0;padding:24px;font:16px sans-serif;background:#eef1f6">
  <div style="background:#fff;border-radius:12px;padding:18px 22px">
    <b>MY BETS</b><p>Football, Eagles +2.5</p>
    <span style="outline:4px solid #e00000;outline-offset:6px">Your bets cannot be shown</span>
  </div></body>`);
writeFileSync(
  path.join(dataFolder, newDetails, pictureFile(brokenKey, 0)),
  await game.screenshot(),
);
await game.close();
new ResultStore(dataFolder).save(
  daily.id,
  {
    state: 'finished',
    startedAt: '2026-12-29T09:00:00Z',
    seconds: 1920,
    ...summarise(ids, events, languages),
    apps: {
      multi: {
        version: 'product-5.0.1.3',
        launcher: 'http://launcher.example/index.html',
        server: 'http://game.example',
        browser: 'Chromium 150.0',
        screen: '1366 x 768',
        player: '123456',
        currency: 'GBP',
        jurisdiction: 'GB',
      },
      single: {
        version: 'product-5.0.1.3',
        launcher: 'https://wallet.example/',
        server: 'http://game.example',
        browser: 'Chromium 150.0',
        screen: '1366 x 768',
        player: 'JoBet123',
        currency: 'USD',
        jurisdiction: 'US',
      },
    },
    money,
    games: (
      [
        ['multi', 'Horses', 'USA', 'running', 'Canned Contents'],
        ['multi', 'Horses', 'Sprints', 'down', undefined],
        ['multi', 'Football', 'World Cup', 'down', undefined],
        ['multi', 'Football', 'Euro', 'blocked', undefined],
        ['multi', 'Dogs', 'Flats', 'running', 'Streaming'],
        ['single', 'Soccer', '', 'running', 'Streaming'],
      ] as const
    ).map(([launch, game, subGame, state, video]) => ({
      id: `${launch} ${game} ${subGame}`,
      launch,
      video,
      game,
      subGame,
      needed: true,
      state,
    })),
  },
  catalogue.tests,
  daily.settings,
  'qa',
);

const app = await openApp(async () => catalogue, project, dataFolder);
try {
  mkdirSync(target, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1200, height: 760 } });
  const open = async (name: string, heading: string) => {
    await page.getByRole('link', { name, exact: true }).click();
    await page.getByRole('heading', { name: heading, exact: true }).waitFor();
  };
  const picture = (name: string) => page.screenshot({ path: path.join(target, `${name}.png`) });

  await page.goto(app.address);
  // With more than 200 tests the areas start collapsed, and the list is virtualized, so a test's
  // checkbox is not in the page until its area is open. Open them before ticking the first few.
  const expandAll = page.getByRole('button', { name: 'Expand all' });
  if (await expandAll.count()) await expandAll.click();
  for (const id of ids.slice(0, 3)) {
    await page.getByRole('checkbox', { name: new RegExp(id) }).check();
  }
  await picture('1-tests');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('checkbox', { name: /Spanish \(Spain/ })
    .check();
  await picture('2-run');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await open('Settings', 'Settings');
  await page.setViewportSize({ width: 1200, height: 1500 });
  await page.getByRole('button', { name: /Single Game Launch/ }).click();
  await picture('3-settings');
  await page.setViewportSize({ width: 1200, height: 760 });
  await page
    .locator('aside .part')
    .filter({ hasText: 'Work with other QAs' })
    .screenshot({ path: path.join(target, '10-share.png') });
  await page
    .locator('aside .part')
    .filter({ hasText: 'Test scripts' })
    .screenshot({ path: path.join(target, '6-scripts.png') });
  await open('My suites', 'My suites');
  await picture('4-my-suites');
  await open('CI/CD', 'CI/CD');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await page.locator('pre').waitFor();
  await picture('7-ci-cd');
  await open('Results', 'Daily launch check results');
  await page.locator('.big').waitFor();
  await page.setViewportSize({ width: 1200, height: 1500 });
  await picture('5-results');
  await page
    .getByRole('region', { name: 'Money of the bets' })
    .screenshot({ path: path.join(target, '11-money.png') });
  await page.locator('.failures .test > summary').click();
  await page.setViewportSize({ width: 1200, height: 2400 });
  await page.getByRole('img', { name: /Picture of the error/ }).waitFor();
  await page.locator('.reproduce').screenshot({ path: path.join(target, '9-steps.png') });
  const report = page.getByRole('group', { name: `For developers, ${brokenKey}` });
  await report.screenshot({ path: path.join(target, '8-developers.png') });
} finally {
  await browser.close();
  await app.close();
}
