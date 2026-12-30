// Uses the built screens in a real browser. Run "npm run build" first.
import { chromium, expect, type Browser, type Page } from '@playwright/test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { listTests, type Catalogue } from '../src/catalogue.ts';
import {
  copyProject,
  newFolder,
  newScript,
  openApp,
  packagesInto,
  sampleCatalogue,
  sharedProject,
} from './helpers.ts';
import type { Project } from '../src/project.ts';
import { fileTime } from '../src/summary.ts';

let browser: Browser;
before(async () => (browser = await chromium.launch()));
after(() => browser.close());

/** Opens the app with its own data, and fails on any error in the page. */
async function withApp(
  list: (project: Project) => Promise<Catalogue>,
  run: (page: Page, app: Awaited<ReturnType<typeof openApp>>) => Promise<void>,
  project = copyProject(),
  dataFolder = newFolder(),
) {
  const app = await openApp(list, project, dataFolder);
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  context.setDefaultTimeout(5000);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    // The browser also logs answers that refuse something on purpose, such as a used name.
    const refused = message.text().includes('status of 400');
    if (message.type() === 'error' && !refused) errors.push(message.text());
  });
  try {
    await page.goto(app.address);
    await run(page, app);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
    await app.close();
  }
}

/** A sample project that Playwright can really run. It borrows this project's packages. */
function runnableProject() {
  const project = copyProject();
  const packages = path.join(project.folder, 'node_modules');
  symlinkSync(path.join(import.meta.dirname, '../node_modules'), packages, 'junction');
  const list = () => listTests(project, { ...process.env, TEST_ENV: 'qa' });
  // Removes only the link, before the copy is deleted.
  const unlink = () => rmSync(packages, { force: true });
  return { project, list, unlink };
}

/** Milliseconds from an action until the screen has been drawn again. */
async function timeTo(page: Page, action: () => unknown): Promise<number> {
  return page.evaluate(`(async () => {
    const start = performance.now();
    (${action})();
    await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
    return Math.round(performance.now() - start);
  })()`);
}

const count = (page: Page) => page.locator('#count');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function save(page: Page, name: string) {
  await button(page, 'Save as suite').click();
  await page.getByLabel('Suite name').fill(name);
  await button(page, 'Save suite').click();
  await expect(count(page)).toContainText(`${name}: `);
}

test('UI-AC-05: 2,500 tests are searched and selected within 200 ms', async () => {
  const catalogue = sampleCatalogue(2500);
  await withApp(
    async () => catalogue,
    async (page) => {
      await page.getByLabel('Select all 2,500 shown').waitFor();
      const select = await timeTo(page, () => document.querySelector<HTMLElement>('#all')!.click());
      assert.ok(select < 200, `selecting took ${select} ms`);
      await expect(count(page)).toHaveText('2,500 tests selected');
      assert.ok((await page.locator('#list .r').count()) < 60);

      await button(page, 'Undo').click();
      await expect(count(page)).toHaveText('0 tests selected');

      await page.getByRole('button', { name: /^Smoke/ }).click();
      await page.getByLabel('Select all 50 shown').check();
      await page.getByRole('button', { name: /^Regression/ }).click();
      await page.getByLabel('Search tests').focus();
      const search = await timeTo(page, () =>
        document.execCommand('insertText', false, 'CASE_1999'),
      );
      assert.ok(search < 200, `searching took ${search} ms`);
      await expect(page.locator('.r.t')).toHaveCount(1);
      await page.getByRole('checkbox', { name: /CASE_1999/ }).check();
      await expect(count(page)).toHaveText('51 tests selected');

      await page.getByLabel('Search tests').fill('nothing like this');
      await expect(page.getByText('No tests match.')).toBeVisible();
    },
  );
});

test('UI-AC-04, UI-AC-09: an area can be selected in part, by range and in full', async () => {
  const catalogue = sampleCatalogue(60);
  await withApp(
    async () => catalogue,
    async (page) => {
      const area = page.getByRole('checkbox', { name: 'Area 1' });
      await page.getByRole('checkbox', { name: /CASE_002/ }).click();
      await page.getByRole('checkbox', { name: /CASE_005/ }).click({ modifiers: ['Shift'] });
      await expect(count(page)).toHaveText('4 tests selected');
      await expect(area).toBeChecked({ indeterminate: true });
      await area.click();
      await expect(count(page)).toHaveText('50 tests selected');

      await button(page, 'Show Area 1 tests').click();
      await expect(page.getByText('CASE_002')).toBeHidden();
      await button(page, 'Expand all').click();
      await expect(page.getByText('CASE_002')).toBeVisible();

      await page.reload();
      await expect(count(page)).toHaveText('50 tests selected');
    },
  );
});

test('UI-AC-16: a suite can be saved, reopened, changed, renamed, copied and deleted', async () => {
  const catalogue = sampleCatalogue(20);
  await withApp(
    async () => catalogue,
    async (page) => {
      await page.getByRole('checkbox', { name: /CASE_003/ }).check();
      await save(page, 'Daily');
      await expect(button(page, 'Save changes')).toBeDisabled();

      await page.getByRole('checkbox', { name: /CASE_004/ }).check();
      await expect(count(page)).toHaveText('Daily: 2 tests selected (not saved)');

      // Unsaved work is not lost without a question.
      await button(page, 'Close suite').click();
      await button(page, 'Cancel').click();
      await button(page, 'Save changes').click();
      await expect(count(page)).toHaveText('Daily: 2 tests selected');
      await button(page, 'Close suite').click();
      await expect(count(page)).toHaveText('0 tests selected');

      await page.getByRole('link', { name: 'My suites' }).click();
      const daily = page.getByRole('article', { name: 'Daily', exact: true });
      await daily.getByRole('button', { name: 'Copy' }).click();
      await page.getByLabel('Suite name').fill('daily');
      await page.locator('dialog .main').click();
      await expect(page.getByRole('alert')).toHaveText('Another suite already has this name.');
      await page.getByLabel('Suite name').fill('Weekly');
      await page.locator('dialog .main').click();

      await daily.getByRole('button', { name: 'Rename' }).click();
      await page.getByLabel('Suite name').fill('Nightly');
      await page.locator('dialog .main').click();
      await page.getByRole('article', { name: 'Weekly' }).getByText('Delete').click();
      await button(page, 'Delete suite').click();
      await expect(page.getByRole('article')).toHaveCount(1);

      // A selection that was never saved is not lost without a question either.
      await button(page, 'New suite').click();
      await page.getByRole('checkbox', { name: /CASE_009/ }).check();
      await page.getByRole('link', { name: 'My suites' }).click();
      await button(page, 'New suite').click();
      await expect(count(page)).toHaveText('1 test selected');
      await page.getByRole('link', { name: 'My suites' }).click();
      await button(page, 'Open').click();
      await expect(page.getByText('The tests you selected will be lost.')).toBeVisible();
      await button(page, 'Leave').click();
      await expect(count(page)).toHaveText('Nightly: 2 tests selected');
      await expect(page.locator('.r.t')).toHaveCount(2);
    },
  );
});

test('UI-AC-17: a suite can be sent to a colleague as a file', async () => {
  const file = path.join(newFolder(), 'suite.json');
  const mine = sampleCatalogue(20);
  await withApp(
    async () => mine,
    async (page) => {
      await page.getByLabel('Select all 20 shown').check();
      await save(page, 'Team suite');
      await page.getByRole('link', { name: 'My suites' }).click();
      const download = page.waitForEvent('download');
      await button(page, 'Export').click();
      assert.equal((await download).suggestedFilename(), 'Team-suite.json');
      await (await download).saveAs(file);
    },
  );
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, 'utf8')).suites[0]), [
    'name',
    'tests',
    'settings',
  ]);

  const colleague = sampleCatalogue(18);
  await withApp(
    async () => colleague,
    async (page) => {
      await page.getByRole('link', { name: 'My suites' }).click();
      await page.locator('input[type=file]').setInputFiles(file);
      await expect(page.getByText('CASE_019, CASE_020')).toBeVisible();
      await page.locator('dialog .main').click();
      await expect(page.getByText('2 tests not in the scripts on this PC')).toBeVisible();
      await button(page, 'Open').click();
      await button(page, 'Continue').click();
      await expect(count(page)).toHaveText('Team suite: 18 tests selected');
    },
  );
});

test('UI-AC-06: a new test appears while the page is open', async () => {
  let size = 5;
  await withApp(
    async () => sampleCatalogue(size),
    async (page, app) => {
      await expect(page.getByLabel('Select all 5 shown')).toBeVisible();
      size = 6;
      writeFileSync(path.join(app.project.folder, 'specs/added.spec.ts'), '// new');
      await expect(page.getByLabel('Select all 6 shown')).toBeVisible();
      await button(page, 'Show 1 new').click();
      await expect(page.locator('.r.t')).toHaveCount(1);
      await expect(page.locator('.r.t')).toContainText('CASE_006');
    },
  );
});

test('UI-AC-06: a new script file is found through Playwright itself', async () => {
  const { project, list, unlink } = runnableProject();
  try {
    await withApp(
      list,
      async (page) => {
        await expect(page.getByLabel('Select all 8 shown')).toBeVisible();
        writeFileSync(
          path.join(project.folder, 'specs/extra.spec.ts'),
          "import { test } from '@playwright/test';\ntest('EXTRA_001: added later', () => {});\n",
        );
        await expect(page.getByLabel('Select all 9 shown')).toBeVisible();
        await expect(page.getByText('EXTRA_001')).toBeVisible();
        unlink();
      },
      project,
    );
  } finally {
    unlink();
  }
});

test('UI-AC-09, UI-AC-16: suites are still there after a restart', async () => {
  const dataFolder = newFolder();
  const catalogue = sampleCatalogue(5);
  const list = async () => catalogue;
  await withApp(
    list,
    async (page) => {
      await page.getByRole('checkbox', { name: /CASE_002/ }).check();
      await save(page, 'Kept');
    },
    copyProject(),
    dataFolder,
  );
  await withApp(
    list,
    async (page) => {
      await page.getByRole('link', { name: 'My suites' }).click();
      await button(page, 'Open').click();
      await expect(count(page)).toHaveText('Kept: 1 test selected');
    },
    copyProject(),
    dataFolder,
  );
});

async function run(page: Page) {
  await button(page, 'Run').click();
  await page.locator('dialog .main').click();
  await expect(page.locator('#live')).toBeVisible();
  await expect(page.locator('#live')).toBeHidden({ timeout: 20_000 });
}
const pick = (page: Page, id: string) => page.getByRole('checkbox', { name: new RegExp(id) });
const open = (page: Page, name: string) => page.getByRole('link', { name, exact: true }).click();
const key = (page: Page, status: string) => page.locator(`.head .key.${status}`);

test('UI-AC-01, UI-AC-02, UI-AC-03: settings are optional, checked and used', async () => {
  const { project, list, unlink } = runnableProject();
  await withApp(
    list,
    async (page) => {
      // DEMO_006 passes only when the player ID is 42.
      await pick(page, 'DEMO_006').check();
      await run(page);
      await expect(key(page, 'failed')).toHaveText('1 failed');

      await open(page, 'Settings');
      await expect(page.getByLabel('Player ID', { exact: true })).toHaveAttribute(
        'placeholder',
        '123456',
      );
      await page.getByLabel('Launcher URL').fill('http://evil.com');
      await expect(page.getByText('not on an approved address')).toBeVisible();
      await open(page, 'Tests');
      await button(page, 'Run').click();
      await expect(page.getByLabel('Launcher URL')).toHaveValue('http://evil.com');
      await page.getByLabel('Launcher URL').fill('');

      await page.getByLabel('Player ID', { exact: true }).fill('42');
      await page.reload();
      await expect(page.getByLabel('Player ID', { exact: true })).toHaveValue('42');
      await expect(page.locator('aside').getByText('Entered here')).toHaveCount(1);
      await open(page, 'Tests');
      await run(page);
      await expect(key(page, 'passed')).toHaveText('1 passed');
      unlink();
    },
    project,
  );
});

test('UI-AC-23: the environment is chosen before a run, for that run only', async () => {
  const { project, list, unlink } = runnableProject();
  await withApp(
    list,
    async (page) => {
      const environment = page.getByLabel('Environment for this run');
      await open(page, 'Settings');
      await page.getByLabel('Player ID', { exact: true }).fill('42');
      await page.getByLabel('Launcher URL').fill('http://qa.example/other');
      await open(page, 'Tests');
      await pick(page, 'DEMO_006').check();
      await button(page, 'Run').click();
      await expect(environment).toHaveValue('qa');
      await expect(environment.locator('option')).toHaveText(['QA', 'DEV']);
      await environment.selectOption('dev');
      const sent = page.waitForRequest('**/api/runs');
      await page.locator('dialog .main').click();
      assert.deepEqual((await sent).postDataJSON().settings, {
        playerId: '42',
        environment: 'dev',
      });
      await expect(page.locator('#live')).toBeVisible();
      await expect(page.locator('#live')).toBeHidden({ timeout: 20_000 });
      // DEMO_006 passes only on QA, so this proves that the scripts received DEV.
      await expect(key(page, 'failed')).toHaveText('1 failed');
      await expect(page.locator('#results')).toContainText('DEV');

      await open(page, 'Tests');
      await button(page, 'Run').click();
      await expect(environment).toHaveValue('qa');
      await button(page, 'Cancel').click();

      await open(page, 'Settings');
      await expect(page.getByLabel('Launcher URL')).toHaveValue('http://qa.example/other');
      await page.getByLabel('Environment').selectOption('dev');
      await expect(page.getByLabel('Launcher URL')).toHaveValue('');
      unlink();
    },
    project,
  );
});

test('UI-AC-26: each result opens its own report, in a new tab at its own address', async () => {
  const { project, list, unlink } = runnableProject();
  await withApp(
    list,
    async (page, { address, dataFolder }) => {
      const openReport = async () => {
        const tab = page.waitForEvent('popup');
        await button(page, 'Playwright report').click();
        return tab;
      };
      await open(page, 'Results');
      await expect(button(page, 'Playwright report')).toBeDisabled();
      await open(page, 'Tests');
      await pick(page, 'DEMO_001').check();
      await run(page);
      const first = await openReport();
      await expect(first.getByText('DEMO_001')).toBeVisible();
      assert.notEqual(new URL(first.url()).origin, address);

      await open(page, 'Tests');
      await pick(page, 'DEMO_001').uncheck();
      await pick(page, 'DEMO_004').check();
      await save(page, 'Other');
      await run(page);
      const second = await openReport();
      await expect(second.getByText('DEMO_004')).toBeVisible();
      await expect(second.getByText('DEMO_001')).toHaveCount(0);

      // The later run of the suite must not replace the report of the first run.
      await page.getByLabel('Results for').selectOption('none');
      const again = await openReport();
      await expect(again.getByText('DEMO_001')).toBeVisible();
      await expect(again.getByText('DEMO_004')).toHaveCount(0);

      // The sample scripts write no Allure results.
      await button(page, 'Allure report').click();
      await expect(page.locator('#toast')).toContainText('no Allure report');
      assert.ok(!existsSync(path.join(dataFolder, 'run-files')));
      unlink();
    },
    project,
  );
});

test('UI-AC-24, UI-AC-25, UI-AC-27, UI-AC-28: results show the version, environment and games', async () => {
  const { project, list, unlink } = runnableProject();
  await withApp(
    list,
    async (page, { address }) => {
      await open(page, 'Settings');
      await page.getByLabel('Application version').fill('9.9');
      await open(page, 'Tests');
      await pick(page, 'DEMO_001').check();
      await run(page);
      const details = page.getByRole('region', { name: 'Environment and version' });
      await expect(details).toContainText('product-1.2');
      await expect(details).toContainText('Differs from 9.9, entered in Settings');
      await expect(details).toContainText('http://game.example');
      const games = page.getByRole('region', { name: 'Games and sub games' });
      await expect(games.locator('li')).toHaveText([/Flats.*Running/, /Sprints.*Not needed.*Down/]);
      await expect(page.getByRole('region', { name: 'Bets placed' })).toContainText('0.50');
      // UI-AC-48
      const money = page.getByRole('region', { name: 'Money of the bets' });
      await expect(money).toContainText('Something is wrong with 1 of 2 bets.');
      await expect(money).toContainText('No bet won during the run');
      await expect(money.locator('tr.why')).toContainText('it should be 99.00');
      await expect(money.locator('tbody tr').first()).toContainText('Match Result: Reds');
      await expect(money.locator('tfoot td').nth(2)).toHaveText('$2.00');
      const modules = page.getByRole('region', { name: 'Game tests' });
      await expect(modules).toContainText('Checks the sample.');
      await expect(modules).toContainText('The test passed.');
      await modules.getByText('DEMO_001').click();
      await modules.getByText('/config').click();
      await expect(modules.locator('.call')).toContainText('The server answered 404');
      await expect(modules.locator('.call')).toContainText('(empty)');
      await expect(modules.locator('.call pre').last()).toHaveText('Not here');
      await expect(page.getByRole('region', { name: 'Slowest tests' })).toContainText('DEMO_001');
      const saved = await (await fetch(`${address}/api/results/none`)).json();
      assert.deepEqual(saved.apps, {
        multi: { version: 'product-1.2', server: 'http://game.example' },
      });
      unlink();
    },
    project,
  );
});

test('UI-AC-10, UI-AC-11, UI-AC-14, UI-AC-19: results are kept for each suite', async () => {
  const { project, list, unlink } = runnableProject();
  await withApp(
    list,
    async (page, app) => {
      await pick(page, 'DEMO_001').check();
      await run(page);
      await open(page, 'Tests');
      for (const id of ['DEMO_002', 'DEMO_003', 'DEMO_004']) await pick(page, id).check();
      await save(page, 'Mixed');
      await open(page, 'Settings');
      await page.getByLabel('Retries').selectOption('1');
      await button(page, 'Save changes').click();
      await expect(button(page, 'Save changes')).toBeDisabled();
      await open(page, 'My suites');
      await run(page);

      await expect(page.locator('.big')).toHaveText('66.7%');
      for (const status of ['passed', 'flaky', 'failed', 'skipped']) {
        await expect(key(page, status)).toHaveText(`1 ${status}`);
      }
      const [suite] = JSON.parse(readFileSync(path.join(app.dataFolder, 'suites.json'), 'utf8'));
      const { startedAt } = await (await fetch(`${app.address}/api/results/${suite.id}`)).json();
      const download = page.waitForEvent('download');
      await button(page, 'Summary PDF').click();
      assert.equal((await download).suggestedFilename(), `Mixed ${fileTime(startedAt)}.pdf`);
      const fullPdf = page.waitForEvent('download');
      await button(page, 'Full PDF').click();
      assert.equal(
        (await fullPdf).suggestedFilename(),
        `Mixed full results ${fileTime(startedAt)}.pdf`,
      );
      assert.equal(
        readFileSync(await (await download).path())
          .subarray(0, 5)
          .toString(),
        '%PDF-',
      );

      await page.getByLabel('Results for').selectOption('Runs without a suite');
      await expect(page.locator('.head .key')).toHaveText(['1 passed']);
      await page.getByLabel('Results for').selectOption('Mixed');

      await page.locator('.failures .test > summary').click();
      await expect(page.locator('.failures').getByText('link removed').first()).toBeVisible();
      assert.doesNotMatch(await page.content(), /secret-value/);
      const folder = path.join(app.dataFolder, 'results');
      assert.equal(readdirSync(folder).length, 2);
      for (const file of readdirSync(folder)) {
        assert.doesNotMatch(readFileSync(path.join(folder, file), 'utf8'), /secret-value/);
      }

      await button(page, 'Select failed tests').click();
      await expect(count(page)).toHaveText('1 test selected');
      const cases = page.waitForEvent('download');
      await button(page, 'Test cases PDF').click();
      assert.match(
        (await cases).suggestedFilename(),
        /^.+ test cases \d{4}-\d\d-\d\d \d\d-\d\d\.pdf$/,
      );

      // Deleting a suite removes its results and leaves the others.
      await open(page, 'My suites');
      await button(page, 'Delete').click();
      await button(page, 'Delete suite').click();
      await expect(page.getByRole('article')).toHaveCount(0);
      assert.deepEqual(readdirSync(folder), ['none.json']);
      unlink();
    },
    project,
  );
});

test('a run can be stopped, and the results say so', async () => {
  const { project, list, unlink } = runnableProject();
  const pidFile = path.join(newFolder(), 'child.pid');
  process.env.CHILD_PID_FILE = pidFile;
  await withApp(
    list,
    async (page) => {
      await pick(page, 'DEMO_001').check();
      await pick(page, 'DEMO_005').check();
      await button(page, 'Run').click();
      await page.locator('dialog .main').click();
      await expect(page.getByText('1 of 2 done')).toBeVisible({ timeout: 15_000 });
      await open(page, 'Tests');
      await expect(button(page, 'Running…')).toBeDisabled();
      await open(page, 'Results');
      await expect.poll(() => existsSync(pidFile)).toBe(true);
      await button(page, 'Stop run').click();
      await expect(page.getByText('This run was stopped')).toBeVisible({ timeout: 10_000 });
      await expect(key(page, 'not-run')).toHaveText('1 not run');
      assert.throws(() => process.kill(Number(readFileSync(pidFile, 'utf8')), 0));
      unlink();
    },
    project,
  );
});

test('closing the app during a run ends the programs of that run', async () => {
  const { project, list, unlink } = runnableProject();
  const pidFile = path.join(newFolder(), 'child.pid');
  process.env.CHILD_PID_FILE = pidFile;
  await withApp(
    list,
    async (page) => {
      await pick(page, 'DEMO_005').check();
      await button(page, 'Run').click();
      await page.locator('dialog .main').click();
      await expect.poll(() => existsSync(pidFile), { timeout: 15_000 }).toBe(true);
      unlink();
    },
    project,
  );
  assert.throws(() => process.kill(Number(readFileSync(pidFile, 'utf8')), 0));
});

test('UI-AC-20: scripts are updated from Git and from a zip on the Settings screen', async () => {
  const { shared, project } = sharedProject();
  const list = (target: Project) => listTests(target, { ...process.env, TEST_ENV: 'qa' });
  const unlink = (folder: string) => rmSync(path.join(folder, 'node_modules'), { force: true });
  const file = path.join(newFolder(), 'scripts.zip');
  newScript(shared, 'NEW_001');
  await withApp(
    list,
    async (page) => {
      await open(page, 'Settings');
      await button(page, 'Get latest scripts').click();
      await page.locator('dialog .main').click();
      await expect(page.getByText('1 new and 0 removed tests')).toBeVisible({ timeout: 15_000 });
      const download = page.waitForEvent('download');
      await button(page, 'Create zip to share').click();
      assert.match((await download).suggestedFilename(), /^Sample-scripts-[0-9a-f]+\.zip$/);
      await (await download).saveAs(file);
      await open(page, 'Tests');
      await expect(page.getByLabel('Select all 9 shown')).toBeVisible();
      unlink(project.folder);
    },
    project,
  );

  const colleague = copyProject();
  packagesInto(colleague.folder);
  writeFileSync(path.join(colleague.folder, 'package-lock.json'), '{}');
  await withApp(
    list,
    async (page) => {
      await open(page, 'Settings');
      await expect(page.getByText('Version not known')).toBeVisible();
      await page.getByLabel('Zip with scripts').setInputFiles(file);
      await expect(page.getByText('a colleague you know')).toBeVisible();
      await page.locator('dialog .main').click();
      await expect(page.getByText('1 new and 0 removed tests')).toBeVisible({ timeout: 15_000 });
      // The app still notices new files after the folder was replaced.
      await open(page, 'Tests');
      await expect(page.getByLabel('Select all 9 shown')).toBeVisible();
      writeFileSync(
        path.join(colleague.folder, 'specs/more.spec.ts'),
        "import { test } from '@playwright/test';\ntest('MORE_001: added', () => {});\n",
      );
      await expect(page.getByLabel('Select all 10 shown')).toBeVisible();
      unlink(colleague.folder);
    },
    colleague,
  );
});

test('UI-AC-12: a suite is prepared for GitHub Actions, and its results come back', async () => {
  const { project } = sharedProject();
  const catalogue = sampleCatalogue(5);
  const outcome = ['expected', 'unexpected', 'flaky'];
  const summary = {
    type: 'test-runner-results',
    version: 1,
    profile: 'team-check',
    environment: 'qa',
    startedAt: '2026-12-29T10:00:00.000Z',
    seconds: 60,
    tests: catalogue.tests.slice(0, 3).map(({ id, title, file }, index) => {
      const error = index === 1 ? 'Error: http://a.b/?launchToken=secret-value' : undefined;
      return { id, title, file, outcome: outcome[index], seconds: 20, error };
    }),
  };
  const file = path.join(newFolder(), 'test-summary.json');
  writeFileSync(file, JSON.stringify(summary));
  await withApp(
    async () => catalogue,
    async (page) => {
      for (const id of ['CASE_001', 'CASE_002', 'CASE_003']) await pick(page, id).check();
      await save(page, 'Team check!');
      await open(page, 'CI/CD');
      await button(page, 'Save profile').click();
      await expect(page.locator('pre')).toContainText('git add run-profiles/team-check.json');
      const saved = path.join(project.folder, 'run-profiles/team-check.json');
      assert.deepEqual(JSON.parse(readFileSync(saved, 'utf8')), {
        version: 1,
        name: 'Team check!',
        tests: { ids: ['CASE_001', 'CASE_002', 'CASE_003'] },
        settings: { browsers: 1, retries: 0 },
      });
      writeFileSync(saved, '{}');
      await button(page, 'Save profile').click();
      await page.getByRole('button', { name: 'Replace' }).click();
      await expect.poll(() => readFileSync(saved, 'utf8').length).toBeGreaterThan(10);

      await page.locator('input[type=file]').setInputFiles(file);
      await expect(page.getByText(/\(1 min\)\. .*3 tests, GitHub Actions/)).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Team check! results' })).toBeVisible();
      await expect(page.locator('.big')).toHaveText('66.7%');
      await page.locator('.failures .test > summary').click();
      await expect(page.locator('.failures pre')).toContainText('link removed');
      assert.doesNotMatch(await page.content(), /secret-value/);

      writeFileSync(file, '{"type":"other"}');
      await open(page, 'CI/CD');
      await page.locator('input[type=file]').setInputFiles(file);
      await expect(page.getByText('not a test-summary file')).toBeVisible();
      rmSync(path.join(project.folder, 'node_modules'), { force: true });
    },
    project,
  );
});

test('UI-AC-30, UI-AC-32, UI-AC-33, UI-AC-34: both launch types run together, with help for developers', async () => {
  const { project, list, unlink } = runnableProject();
  await withApp(
    list,
    async (page) => {
      const launches = page.getByRole('group', { name: 'How the game is launched' });
      await launches.getByRole('button', { name: /Single Game Launch/ }).click();
      await expect(pick(page, 'DEMO_001')).toHaveCount(0);
      await pick(page, 'DEMO_007').check();
      await launches.getByRole('button', { name: /Multi Game Launch/ }).click();
      await expect(pick(page, 'DEMO_007')).toHaveCount(0);
      await pick(page, 'DEMO_001').check();
      await save(page, 'Both');
      await open(page, 'My suites');
      await expect(page.getByRole('article')).toContainText('1 Multi Game, 1 Single Game');
      await run(page);

      const details = page.getByRole('region', { name: 'Environment and version' });
      await expect(details).toHaveCount(2);
      await expect(details.first()).toContainText('product-1.2');
      await expect(details.last()).toContainText('single-3.4');
      const games = page.getByRole('region', { name: 'Games and sub games' });
      await expect(games).toContainText('Flats');
      await expect(games).toContainText('Streaming');
      await expect(games).toContainText('Canned Contents');
      await expect(page.getByRole('region', { name: 'Multi Game tests' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Single Game API tests' })).toBeVisible();

      const failed = page.getByRole('region', { name: 'Failed tests' });
      await failed.getByText('DEMO_007').click();
      const help = failed.getByRole('group', { name: 'For developers, DEMO_007' });
      await expect(help).toContainText('Expected "JoBet123", but found "undefined"');
      await expect(help.locator('.call')).toContainText('Bet history');
      await expect(help.locator('.call')).toContainText('500 Server Error');
      await expect(help.locator('tr.err')).toContainText('playerUid');
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await help.getByRole('button', { name: 'Copy report' }).click();
      await expect(help.getByRole('button', { name: 'Copied' })).toBeVisible();
      const text = await page.evaluate(() => navigator.clipboard.readText());
      assert.match(text, /CALLS TO CHECK FIRST[^]*Unknown player[^]*player is undefined/);
      unlink();
    },
    project,
  );
});

test('UI-AC-31, UI-AC-35: a full game URL and tabs are checked before a run', async () => {
  await withApp(
    async () => sampleCatalogue(2),
    async (page) => {
      await open(page, 'Settings');
      await page.getByRole('button', { name: /Single Game Launch/ }).click();
      const url = page.getByLabel('Full Single Game URL');
      await url.fill('https://evil.com/?sessionid=secret');
      await expect(page.getByText('The game URL must be on')).toBeVisible();
      await url.fill('https://new.example/?sessionid=secret');
      await expect(page.getByText('The game URL must be on')).toHaveCount(0);
      await expect(page.locator('aside')).not.toContainText('secret');
      await page.getByLabel('Parallel tabs in one browser').selectOption('3');
      await expect(page.getByText('tests must run one at a time')).toBeVisible();
      await url.fill('');
      await expect(page.getByText('tests must run one at a time')).toHaveCount(0);
    },
  );
});

test('UI-AC-36, UI-AC-37, UI-AC-38: tests run in each language, and show their steps and dates', async () => {
  const { project, list, unlink } = runnableProject();
  await withApp(
    list,
    async (page, { address }) => {
      await expect(page).toHaveTitle('Inspired Test Runner');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Inspired Test Runner');
      await pick(page, 'DEMO_001').check();
      await pick(page, 'DEMO_007').check();
      await open(page, 'Settings');
      await page.getByRole('checkbox', { name: /Spanish/ }).check();
      await expect(page.locator('aside')).toContainText('es-ES');
      await open(page, 'Tests');
      await button(page, 'Run').click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('checkbox', { name: /Spanish/ })).toBeChecked();
      await dialog.getByRole('checkbox', { name: /Greek/ }).check();
      await expect(dialog).toContainText('2 tests in 2 languages is 4 tests');
      await dialog.getByRole('button', { name: 'Run', exact: true }).click();

      const languages = page.getByRole('region', { name: 'Results by language' });
      await expect(languages.locator('tbody tr')).toHaveText([/Spanish.*1.*1/, /Greek.*1.*1/], {
        timeout: 40_000,
      });
      await expect(page.getByText(/Run started \d+ \w+ \d{4}.*ended/)).toBeVisible();
      const failed = page.getByRole('region', { name: 'Failed tests' });
      await expect(failed.locator('.test')).toHaveCount(2);
      await languages.getByRole('button', { name: 'Greek' }).click();
      await expect(failed.locator('.test')).toHaveCount(1);
      await failed.getByText('DEMO_007').click();
      await expect(failed.locator('.hand > li')).toHaveText([
        /Open the launch link/,
        /Read the player.*The fault is seen here/,
      ]);
      // The picture is the one that the scripts attached.
      const picture = failed.getByRole('img', { name: /Picture of the error\. The player/ });
      await expect
        .poll(() => picture.evaluate((image) => (image as HTMLImageElement).naturalWidth))
        .toBe(1);
      await failed.getByText('Everything the test did').click();
      await expect(failed.locator('.steps li')).toHaveText([
        /1\. Open the launch link.*Done/,
        /2\. Read the player.*Failed/,
        /Check that the value is "JoBet123".*The test stopped here\..*Failed/,
      ]);
      const report = failed.getByRole('group', { name: /Steps to reproduce/ });
      await expect(report).toContainText('LanguageGreek');
      await expect(report).toContainText('Actual result');
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await report.getByRole('button', { name: 'Copy steps' }).click();
      await expect(report.getByRole('button', { name: 'Copied' })).toBeVisible();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      assert.match(copied, /STEPS TO REPRODUCE\r?\n1\. Open the launch link/);
      const saved = await (await fetch(`${address}/api/results/none`)).json();
      assert.deepEqual(saved.counts, { passed: 2, failed: 2, flaky: 0, skipped: 0, 'not run': 0 });

      // Runs again only what failed, in the languages where it failed.
      await button(page, 'Select failed tests').click();
      await expect(page.getByText('1 test selected, with')).toBeVisible();
      unlink();
    },
    project,
  );
});

test('UI-AC-40, UI-AC-41: Settings shows only the chosen launch type', async () => {
  await withApp(
    async () => sampleCatalogue(5),
    async (page) => {
      await open(page, 'Settings');
      const choose = (name: string) =>
        page
          .getByRole('group', { name: 'Launch type to set up' })
          .getByRole('button', { name: new RegExp(name) });
      const aside = page.locator('aside');
      await expect(choose('Multi Game Launch')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByLabel('Launcher URL')).toBeVisible();
      await expect(page.getByLabel('Wallet URL')).toBeHidden();
      await expect(aside).not.toContainText('Wallet URL');
      await page.getByLabel('Player ID', { exact: true }).fill('42');

      await choose('Single Game Launch').click();
      await expect(page.getByLabel('Launcher URL')).toBeHidden();
      await expect(page.getByLabel('Wallet URL')).toBeVisible();
      await expect(aside).not.toContainText('Launcher URL');
      // Values of the other launch type are kept, and its button says so.
      await expect(choose('Multi Game Launch')).toContainText('1 entered here');
      const stake = page.getByLabel('Expected Min Stake');
      await expect(stake).toHaveAttribute('placeholder', '0.01');
      await stake.fill('abc');
      await expect(page.getByText('Enter an amount above 0')).toBeVisible();

      // A wrong value stays noticeable while the other launch type is shown.
      await choose('Multi Game Launch').click();
      await expect(page.getByLabel('Player ID', { exact: true })).toHaveValue('42');
      await expect(choose('Single Game Launch')).toContainText('A value needs your attention');
      await choose('Single Game Launch').click();
      await stake.fill('0.05');
      await expect(aside).toContainText('0.05');
      await expect(choose('Single Game Launch')).toContainText('1 entered here');
    },
  );
});

test('UI-AC-43, UI-AC-44: a QA shares tests and suites, and a colleague adds them', async () => {
  const [sender, receiver] = [sharedProject(), sharedProject()];
  const list = (target: Project) => listTests(target, { ...process.env, TEST_ENV: 'qa' });
  const unlink = (folder: string) => rmSync(path.join(folder, 'node_modules'), { force: true });
  const code =
    "import { test } from '@playwright/test';\ntest('SHARE_001: made here', () => {});\n";
  writeFileSync(path.join(sender.project.folder, 'specs/share.spec.ts'), code);
  const file = path.join(newFolder(), 'changes.json');
  await withApp(
    list,
    async (page) => {
      await pick(page, 'SHARE_001').check();
      await button(page, 'Save as suite').click();
      await page.locator('#suite-name').fill('Shared suite');
      await page.locator('dialog .main').click();
      await expect(page.locator('dialog')).toBeHidden();
      await open(page, 'Settings');
      await button(page, 'Share my changes').click();
      const dialog = page.getByRole('dialog');
      await expect(
        dialog.getByRole('checkbox', { name: /share\.spec\.ts.*SHARE_001/ }),
      ).toBeChecked();
      await dialog.getByRole('checkbox', { name: 'Shared suite' }).check();
      const download = page.waitForEvent('download');
      await dialog.locator('.main').click();
      assert.match((await download).suggestedFilename(), /^test-changes-\d{4}-.*\.json$/);
      await (await download).saveAs(file);
      unlink(sender.project.folder);
    },
    sender.project,
  );
  await withApp(
    list,
    async (page) => {
      await open(page, 'Settings');
      await page.getByLabel('File with changes').setInputFiles(file);
      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText('New: specs/share.spec.ts');
      await expect(dialog).toContainText('Suites: Shared suite');
      await dialog.locator('.main').click();
      await expect(
        page.getByText(/New tests: SHARE_001\..*Added suites: Shared suite/),
      ).toBeVisible({
        timeout: 20_000,
      });
      await open(page, 'Tests');
      await expect(pick(page, 'SHARE_001')).toBeVisible();
      await open(page, 'Settings');
      await button(page, 'Undo added changes').click();
      await page.locator('dialog .main').click();
      await expect(page.getByText(/added changes were undone/)).toBeVisible({ timeout: 20_000 });
      await expect(button(page, 'Undo added changes')).toBeHidden();
      unlink(receiver.project.folder);
    },
    receiver.project,
  );
});
