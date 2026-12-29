// Uses the built screens in a real browser. Run "npm run build" first.
import { chromium, expect, type Browser, type Page } from '@playwright/test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { listTests, type Catalogue } from '../src/catalogue.ts';
import { copyProject, newFolder, openApp, sampleCatalogue } from './helpers.ts';

let browser: Browser;
before(async () => (browser = await chromium.launch()));
after(() => browser.close());

/** Opens the app with its own data, and fails on any error in the page. */
async function withApp(
  list: () => Promise<Catalogue>,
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
  const project = copyProject();
  // The copy needs Playwright, so it borrows this project's packages.
  const packages = path.join(project.folder, 'node_modules');
  symlinkSync(path.join(import.meta.dirname, '../node_modules'), packages, 'junction');
  const list = () => listTests(project, { ...process.env, TEST_ENV: 'qa' });
  try {
    await withApp(
      list,
      async (page) => {
        await expect(page.getByLabel('Select all 7 shown')).toBeVisible();
        writeFileSync(
          path.join(project.folder, 'specs/extra.spec.ts'),
          "import { test } from '@playwright/test';\ntest('EXTRA_001: added later', () => {});\n",
        );
        await expect(page.getByLabel('Select all 8 shown')).toBeVisible();
        await expect(page.getByText('EXTRA_001')).toBeVisible();
        unlinkSync(packages);
      },
      project,
    );
  } finally {
    rmSync(packages, { force: true });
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
