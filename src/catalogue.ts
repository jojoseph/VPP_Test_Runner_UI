import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { apiPrefix, launchOf, type LaunchType } from './area.ts';
import { playwrightCli, type Project } from './project.ts';
import { redact } from './redact.ts';

export type SuiteName = 'regression' | 'sanity' | 'smoke';

/** Such as AC-01, or SG-SLP-AC01 in the single game suite. SG-SLP-001 is a test case. */
const criterionTag = /^(?:SG-[A-Z]+-)?AC-?\d+$/;

export interface TestCase {
  id: string;
  title: string;
  area: string;
  launch: LaunchType;
  file: string;
  /** The line that selects this test in Playwright's --test-list file. */
  listLine: string;
  criteria: string[];
  tags: string[];
  suites: SuiteName[];
}

export interface Catalogue {
  tests: TestCase[];
  /** Tests that cannot be offered, with the reason. They do not hide the other tests. */
  problems: string[];
}

interface ListedSuite {
  title: string;
  specs?: { title: string; file: string; tags: string[] }[];
  suites?: ListedSuite[];
}

export function buildCatalogue(suites: ListedSuite[], exclude: string[]): Catalogue {
  const tests: TestCase[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();

  const visit = (suite: ListedSuite, groups: string[]): void => {
    for (const spec of suite.specs ?? []) {
      const file = spec.file.replaceAll('\\', '/');
      if (exclude.some((start) => file.startsWith(start))) continue;
      const match = /^([A-Z]+_\d{3,}): (.+)$/.exec(spec.title);
      const titles = [...groups, spec.title];
      if (!match) {
        problems.push(`"${spec.title}" in ${file} has no ID such as GAME_001.`);
      } else if (seen.has(match[1])) {
        problems.push(`${match[1]} is used more than once. Only the first test is listed.`);
      } else if (titles.some((title) => /[›\r\n]/.test(title))) {
        problems.push(`${match[1]} has a character in its title that Playwright cannot select.`);
      } else {
        seen.add(match[1]);
        const tags = spec.tags.map((tag) => tag.replace(/^@/, ''));
        tests.push({
          id: match[1],
          title: match[2],
          area: areaName(file),
          launch: launchOf(file),
          file,
          listLine: [file, ...titles].join(' › '),
          criteria: tags.filter((tag) => criterionTag.test(tag)),
          tags: tags.filter((tag) => !criterionTag.test(tag)),
          suites: [],
        });
      }
    }
    for (const child of suite.suites ?? []) visit(child, [...groups, child.title]);
  };
  // The outermost suites are files, so their titles are not group names.
  for (const suite of suites) visit(suite, []);

  tests.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
  assignSuites(tests);
  return { tests, problems };
}

function areaName(file: string): string {
  const name = path.posix.basename(file).replace(/\.(spec|test)\.\w+$/, '');
  const words = name.replaceAll(/[-_]+/g, ' ');
  const title = words.charAt(0).toUpperCase() + words.slice(1);
  return /^(single\/)?api\//.test(file) ? `${apiPrefix}${title}` : title;
}

/** Works out Regression, Smoke and Sanity for each area. An area is one spec file. */
export function assignSuites(tests: TestCase[]): void {
  for (const area of Map.groupBy(tests, (test) => test.file).values()) {
    const has = (test: TestCase, tag: string) => test.tags.includes(tag);
    const smokeAllowed = area.filter((test) => !has(test, 'not-smoke'));
    const sanityAllowed = area.filter((test) => !has(test, 'not-sanity'));

    const tagged = smokeAllowed.filter((test) => has(test, 'smoke'));
    const firstPositive = smokeAllowed.filter((test) => has(test, 'positive')).slice(0, 1);
    const smoke = new Set(tagged.length ? tagged : firstPositive);

    const sanity = new Set(sanityAllowed.filter((test) => smoke.has(test) || has(test, 'sanity')));
    for (const criterion of new Set(area.flatMap((test) => test.criteria))) {
      const covering = sanityAllowed.filter((test) => test.criteria.includes(criterion));
      if (!covering.length || covering.some((test) => sanity.has(test))) continue;
      sanity.add(covering.find((test) => has(test, 'positive')) ?? covering[0]);
    }

    for (const test of area) {
      test.suites = ['regression'];
      if (sanity.has(test)) test.suites.push('sanity');
      if (smoke.has(test)) test.suites.push('smoke');
    }
  }
}

/** Asks Playwright for its tests. Nothing is run. */
export async function listTests(
  project: Project,
  env: NodeJS.ProcessEnv,
  testListFile?: string,
): Promise<Catalogue> {
  const args = [playwrightCli(project), 'test', '--list', '--reporter=json'];
  if (testListFile) args.push('--test-list', testListFile);
  let output: string;
  try {
    ({ stdout: output } = await promisify(execFile)(process.execPath, args, {
      cwd: project.folder,
      env: { ...env, PW_TEST_REPORTER: '' },
      maxBuffer: 100 * 1024 * 1024,
      windowsHide: true,
    }));
  } catch (error) {
    const { stdout, stderr } = error as { stdout?: string; stderr?: string };
    throw new Error(
      `Playwright could not list the tests.\n${redact(readErrors(stdout) || stderr || String(error))}`,
    );
  }
  return buildCatalogue(JSON.parse(output).suites, project.exclude);
}

function readErrors(output?: string): string {
  try {
    const { errors } = JSON.parse(output ?? '') as { errors: { message: string }[] };
    return errors.map((error) => error.message).join('\n');
  } catch {
    return output ?? '';
  }
}
