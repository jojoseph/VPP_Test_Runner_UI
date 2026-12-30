// What a QA needs to repeat a failed test by hand and to report it.
import { launchNames } from './area.ts';
import type { AppDetails } from './details.ts';
import type { SavedResult } from './result-store.ts';
import { appsOf } from './results.ts';
import { stoppedAt, type ShownStep } from './steps.ts';
import { dateTime, shortReason } from './summary.ts';

/** One thing to do by hand. */
export interface HandStep {
  title: string;
  /** What the test did in this step, such as the price it clicked. */
  details: string[];
}

export interface Reproduction {
  title: string;
  /** What must be in place before the first step. */
  before: [string, string][];
  /** Up to the step where the fault was seen, without the checks of the test. */
  steps: HandStep[];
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

interface Branch {
  title: string;
  parts: Branch[];
}

const isCheck = (title: string) => /^(Check\b|Repeat the checks|Wait for )/.test(title);

/** Puts parts under their steps, and leaves out what the test only checked. */
function actionsOf(steps: ShownStep[]): Branch[] {
  const root: Branch = { title: '', parts: [] };
  const path = [root];
  for (const { title, level = 0 } of steps) {
    const branch: Branch = { title, parts: [] };
    path.length = Math.min(path.length, level + 1);
    if (!isCheck(title)) path.at(-1)!.parts.push(branch);
    path.push(branch);
  }
  return root.parts;
}

/** The smallest actions, because they name the event, price or stake. */
const smallest = ({ parts }: Branch): string[] =>
  parts.flatMap((part) => (part.parts.length ? smallest(part) : [part.title]));

/** The words that both titles start with. */
function sharedStart(a: string, b: string): string {
  const [first, second] = [a.split(' '), b.split(' ')];
  const end = first.findIndex((word, index) => word !== second[index]);
  return first.slice(0, end < 0 ? undefined : end).join(' ');
}

/** "Read the prices of NFL", "... of NHL" and "... of Horses" become one step. */
function joinRepeated(actions: Branch[]): HandStep[] {
  const steps: HandStep[] = [];
  for (let index = 0; index < actions.length;) {
    const start = actions[index + 1]
      ? sharedStart(actions[index].title, actions[index + 1].title)
      : '';
    let end = index + 1;
    while (end < actions.length && actions[end].title.startsWith(`${start} `)) end++;
    const same = actions.slice(index, end);
    if (start.split(' ').length >= 2 && same.length >= 3) {
      const names = same.map(({ title }) => title.slice(start.length + 1));
      const inEach = same[0].parts
        .map(({ title }) => title)
        .filter((title) => same.every(({ parts }) => parts.some((part) => part.title === title)));
      steps.push({ title: `${start} each of these: ${names.join('; ')}`, details: inEach });
      index = end;
    } else {
      steps.push({ title: actions[index].title, details: smallest(actions[index]) });
      index++;
    }
  }
  return steps;
}

const openLink = 'Open the launch link';

/** A short list of what to do by hand, up to the step where the fault was seen. */
export function handSteps(steps: ShownStep[]): HandStep[] {
  const stop = stoppedAt(steps);
  const done = steps.slice(0, stop < 0 ? undefined : stop + 1);
  const actions = actionsOf(done);
  // How the test gets a launch link says nothing about the fault, unless it stopped there.
  const link = actions.findIndex(({ title }) => title.startsWith('Create a launch link'));
  const usual = link >= 0 && actions.length > link + 1;
  if (usual) actions.splice(link, 1);
  const opens = actions.filter(({ title }) => title === openLink);
  for (const again of opens.slice(1)) again.title = 'Open the same launch link again';
  if (usual && actions[0] === opens[0]) {
    actions[0].title = 'Launch the game with the test details below';
  } else if (usual) {
    // The test changed the link first, for example by removing the currency.
    actions.unshift({ title: 'Create a launch link with the test details below', parts: [] });
  }
  const hand = joinRepeated(actions);
  // The fault can be in the first check, before anything was done.
  return hand.length ? hand : done.slice(-1).map(({ title }) => ({ title, details: [] }));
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
    steps: handSteps(steps),
    expected: `${capital(test.title)}.`,
    actual: shortReason(test.error, 800),
  };
}

/** Text for a bug report. */
export function reproductionText({ title, before, steps, expected, actual }: Reproduction): string {
  return [
    title,
    `EXPECTED RESULT\n${expected}`,
    `ACTUAL RESULT\n${actual}`,
    [
      'STEPS TO REPRODUCE',
      ...steps.flatMap(({ title: step, details }, index) => [
        `${index + 1}. ${step}`,
        ...details.map((detail) => `   - ${detail}`),
      ]),
    ].join('\n'),
    ['TEST DETAILS', ...before.map(([name, value]) => `${name}: ${value}`)].join('\n'),
  ].join('\n\n');
}
