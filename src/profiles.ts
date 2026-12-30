import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { TestCase } from './catalogue.ts';
import { launchTypes } from './area.ts';
import { cleanApp, cleanGames, type AppsByLaunch } from './details.ts';
import type { Project } from './project.ts';
import { redact } from './redact.ts';
import type { SavedResult } from './result-store.ts';
import { keyOf, type Status } from './results.ts';
import { readZipFiles } from './script-zip.ts';
import { UserError, type SavedSuite } from './suites.ts';
import { fullUrls } from './settings-rules.ts';
import type { SuiteContent } from './suite-file.ts';

const summaryFile = 'test-summary.json';

/** The file name for a suite, with only small letters, digits and hyphens. */
export function profileName(suiteName: string): string {
  const name = suiteName
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 64)
    .replace(/^-+|-+$/g, '');
  if (!name) throw new UserError('Give the suite a name with letters or digits first.');
  return name;
}

/** Writes the run profile that GitHub Actions reads. It is not committed or pushed. */
export function saveProfile(
  project: Project,
  suite: SuiteContent,
  replace: boolean,
): { name: string; exists: boolean } {
  if (!existsSync(path.join(project.folder, '.git'))) {
    throw new UserError('Only a PC that gets its scripts from Git can save a profile.');
  }
  if (fullUrls.some((name) => suite.settings[name])) {
    throw new UserError(
      'This suite has a full game URL, which holds a session and must not be shared. Clear it in Settings first.',
    );
  }
  const name = profileName(suite.name);
  // The pipeline has no screen to show a browser on.
  const { headed: _headed, ...settings } = suite.settings;
  const profile = {
    version: 1,
    name: suite.name,
    tests: { ids: suite.ids },
    // Written in full, because the pipeline has other defaults than this app.
    settings: { ...settings, browsers: settings.browsers ?? 1, retries: settings.retries ?? 0 },
  };
  const text = JSON.stringify(profile, null, 2) + '\n';
  const folder = path.join(project.folder, 'run-profiles');
  const file = path.join(folder, `${name}.json`);
  if (
    existsSync(file) &&
    !replace &&
    readFileSync(file, 'utf8').replaceAll('\r\n', '\n') !== text
  ) {
    return { name, exists: true };
  }
  mkdirSync(folder, { recursive: true });
  writeFileSync(file, text);
  return { name, exists: false };
}

const outcomes: Record<string, Status> = {
  expected: 'passed',
  unexpected: 'failed',
  flaky: 'flaky',
  skipped: 'skipped',
  'not run': 'not run',
};

/** Reads the summary of a pipeline run, or the zip that GitHub puts around it. */
export async function readPipelineResult(
  content: Buffer,
  suites: SavedSuite[],
  known: TestCase[],
): Promise<{ suite?: SavedSuite; result: SavedResult }> {
  const damaged = new UserError('This is not a test-summary file from GitHub Actions.');
  let text: Buffer | undefined = content;
  if (content.subarray(0, 2).toString() === 'PK') {
    text = (await readZipFiles(content)).get(summaryFile);
  }
  let data;
  try {
    data = JSON.parse(text!.toString('utf8'));
  } catch {
    throw damaged;
  }
  const isText = (value: unknown, limit: number) =>
    typeof value === 'string' && value.length <= limit;
  const isTime = (value: unknown) => typeof value === 'number' && value >= 0;
  if (data?.type !== 'test-runner-results' || data.version !== 1) throw damaged;
  if (!isText(data.startedAt, 40) || Number.isNaN(Date.parse(data.startedAt))) throw damaged;
  if (!isText(data.environment, 60) || !isTime(data.seconds) || !Array.isArray(data.tests)) {
    throw damaged;
  }

  const cases = new Map(known.map((test) => [test.id, test]));
  const counts: Record<Status, number> = {
    passed: 0,
    failed: 0,
    flaky: 0,
    skipped: 0,
    'not run': 0,
  };
  const seen = new Set<string>();
  const tests = data.tests.map((test: Record<string, unknown>) => {
    const id = String(test?.id);
    const status = Object.hasOwn(outcomes, String(test?.outcome))
      ? outcomes[String(test.outcome)]
      : undefined;
    const language = /^[a-z]{2}(-[A-Za-z]{2,4})+$/.exec(String(test?.language))?.[0];
    const key = keyOf({ id, language });
    const valid =
      /^[A-Z]+_\d{3,9}$/.test(id) &&
      !seen.has(key) &&
      status &&
      isText(test.title, 500) &&
      isText(test.file, 300) &&
      isTime(test.seconds);
    if (!valid) throw damaged;
    seen.add(key);
    counts[status!]++;
    return {
      id,
      language,
      title: String(test.title),
      area: cases.get(id)?.area ?? String(test.file),
      launch: launchTypes.find((type) => type === test.launch),
      status: status!,
      seconds: test.seconds as number,
      error: isText(test.error, 100_000) ? redact(String(test.error)) : undefined,
    };
  });
  if (!tests.length) throw new UserError('No tests ran in this pipeline run.');

  const suite = suites.find((item) => {
    try {
      return profileName(item.name) === data.profile;
    } catch {
      return false;
    }
  });
  const apps: AppsByLaunch = {};
  for (const type of launchTypes) {
    // Older summaries have one app, which was always a lobby.
    const app = cleanApp(data.apps?.[type] ?? (type === 'multi' ? data.app : undefined));
    if (app) apps[type] = app;
  }
  return {
    suite,
    result: {
      state: data.stopped || counts['not run'] ? 'stopped' : 'finished',
      startedAt: new Date(data.startedAt).toISOString(),
      seconds: data.seconds,
      counts,
      tests,
      errors: [],
      environment: data.environment,
      settings: suite?.settings ?? {},
      apps,
      games: cleanGames(data.games),
      source: 'GitHub Actions',
    },
  };
}
