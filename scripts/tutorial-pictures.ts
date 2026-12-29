// Takes the pictures for tutorialUI.md in the AutomatioFW folder. Run "npm run pictures".
// Uses the real test names, but sample settings and results. It never contacts QA.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { listTests } from '../src/catalogue.ts';
import { loadProject } from '../src/project.ts';
import { ResultStore } from '../src/result-store.ts';
import { summarise } from '../src/results.ts';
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
git(project.folder, 'init', '-q', '-b', 'main');
git(project.folder, 'add', '.');
git(project.folder, 'commit', '-qm', 'sample');
const suites = new SuiteStore(project, dataFolder);
const daily = suites.add({ name: 'Daily launch check', ids, settings: { retries: 1 } });
suites.add({ name: 'Quick check', ids: ids.slice(0, 2), settings: {} });

const outcomes = { 1: 'unexpected', 7: 'flaky', 11: 'skipped' } as const;
const events = ids.map((id, index): RunEvent => {
  const outcome = outcomes[index as keyof typeof outcomes] ?? 'expected';
  const error =
    outcome === 'unexpected'
      ? "Error: expect(locator).toBeVisible() failed\n\nLocator: getByRole('heading', { name: 'An Error has occurred' })\nTimeout: 60000ms"
      : undefined;
  return { type: 'test', id, outcome, interrupted: false, seconds: 20, error };
});
new ResultStore(dataFolder).save(
  daily.id,
  {
    state: 'finished',
    startedAt: '2026-12-29T09:00:00Z',
    seconds: 260,
    ...summarise(ids, events),
    app: {
      version: 'product-5.0.1.3',
      launcher: 'http://launcher.example/index.html',
      server: 'http://game.example',
      browser: 'Chromium 150.0',
      screen: '1366 x 768',
      player: '123456',
      currency: 'GBP',
      jurisdiction: 'GB',
    },
    games: (
      [
        ['Horses', 'USA', 'running'],
        ['Horses', 'Sprints', 'down'],
        ['Horses', 'Flats', 'running'],
        ['Football', 'World Cup', 'down'],
        ['Football', 'Euro', 'blocked'],
        ['Dogs', 'Flats', 'running'],
      ] as const
    ).map(([game, subGame, state]) => ({
      id: `${game} ${subGame}`,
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
const browser = await chromium.launch();
try {
  mkdirSync(target, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1200, height: 760 } });
  const open = async (name: string, heading: string) => {
    await page.getByRole('link', { name, exact: true }).click();
    await page.getByRole('heading', { name: heading, exact: true }).waitFor();
  };
  const picture = (name: string) => page.screenshot({ path: path.join(target, `${name}.png`) });

  await page.goto(app.address);
  for (const id of ids.slice(0, 3)) {
    await page.getByRole('checkbox', { name: new RegExp(id) }).check();
  }
  await picture('1-tests');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await picture('2-run');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await open('Settings', 'Settings');
  await picture('3-settings');
  await page.locator('aside .part').screenshot({ path: path.join(target, '6-scripts.png') });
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
} finally {
  await browser.close();
  await app.close();
}
