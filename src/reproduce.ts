// What a QA needs to repeat a failed test by hand and to report it.
import { launchNames } from './area.ts';
import type { AppDetails } from './details.ts';
import type { SavedResult } from './result-store.ts';
import { appsOf } from './results.ts';
import { stoppedAt, type ShownStep } from './steps.ts';
import { dateTime, shortReason } from './summary.ts';

export interface Reproduction {
  title: string;
  /** What must be in place before the first step. */
  before: [string, string][];
  /** Up to the step where the test stopped, with numbers such as 2 and 2.1. */
  steps: { number: string; title: string; level: number }[];
  expected: string;
  actual: string;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Numbers for the steps. A part of step 2 is 2.1, and a part of that is 2.1.1. */
export function numberSteps(steps: ShownStep[]): string[] {
  const counts: number[] = [];
  return steps.map(({ level = 0 }) => {
    // A step can be deeper than its parent by more than one, if a step between was left out.
    while (counts.length <= level) counts.push(0);
    counts.length = level + 1;
    counts[level]++;
    return counts.filter((count) => count > 0).join('.');
  });
}

export function reproduce(
  result: SavedResult,
  test: SavedResult['tests'][number],
  steps: ShownStep[],
  language?: string,
): Reproduction {
  const launch = test.launch ?? 'multi';
  const app: AppDetails = appsOf(result)[launch] ?? {};
  const player = [app.player, app.currency, app.jurisdiction].filter(Boolean).join(', ');
  const stop = stoppedAt(steps);
  const numbers = numberSteps(steps);
  const before: [string, string | undefined][] = [
    ['Launch', `${launchNames[launch]} Launch`],
    ['Environment', result.environment.toUpperCase()],
    ['Launch page', app.launcher],
    ['Player', player],
    ['Language', language],
    ['Application version', app.version],
    ['Browser', [app.browser, app.screen && `window ${app.screen}`].filter(Boolean).join(', ')],
    ['Seen on', dateTime(result.startedAt)],
  ];
  return {
    title: `${test.id}: ${capital(test.title)}`,
    before: before.flatMap(([name, value]) => (value ? [[name, value]] : [])),
    steps: steps
      .map(({ title, level = 0 }, index) => ({ number: numbers[index], title, level }))
      .slice(0, stop < 0 ? undefined : stop + 1),
    expected: `${capital(test.title)}.`,
    actual: shortReason(test.error),
  };
}

/** Text for a bug report. */
export function reproductionText({ title, before, steps, expected, actual }: Reproduction): string {
  return [
    title,
    ['BEFORE YOU START', ...before.map(([name, value]) => `${name}: ${value}`)].join('\n'),
    [
      'STEPS TO REPRODUCE',
      ...steps.map((step) => `${'   '.repeat(step.level)}${step.number}. ${step.title}`),
    ].join('\n'),
    `EXPECTED RESULT\n${expected}`,
    `ACTUAL RESULT\n${actual}`,
  ].join('\n\n');
}
