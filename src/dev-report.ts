// What a developer needs from a failed test, as they would find it with F12 in the browser.
import type { NetworkCall, TestDetails } from './details.ts';
import { appName } from './app-name.ts';
import { stoppedAt } from './steps.ts';

/** Lower comes first. A refused call says more than a slow one. */
function weight({ problems, name }: NetworkCall): number {
  const has = (pattern: RegExp) => problems.some((problem) => pattern.test(problem));
  const kind = has(/^(The server answered|No answer)/)
    ? 0
    : has(/^The parameter .*(missing|undefined|null|NaN|but the launch)/)
      ? 1
      : has(/^Slow/)
        ? 3
        : 2;
  // Calls of the game itself come before pictures, styles and other services.
  return kind + (name ? 0 : 4);
}

/** Calls that may explain a failure, the most likely first. */
export function findSuspects(calls: NetworkCall[]): NetworkCall[] {
  const seen = new Set<string>();
  return calls
    .filter((call) => call.problems.length)
    .sort((a, b) => weight(a) - weight(b) || b.at - a.at)
    .filter((call) => {
      const key = [call.method, call.url, ...call.problems].join();
      return !seen.has(key) && seen.add(key);
    });
}

export interface ShownParam {
  name: string;
  value: string;
  problem?: string;
}

/** The parameters that were sent, and those that should have been. */
export function listParams({ params, problems }: NetworkCall): ShownParam[] {
  const about = (name: string) =>
    problems
      .find((problem) => problem.startsWith(`The parameter "${name}" `))
      ?.replace(`The parameter "${name}" `, '');
  const sent = Object.entries(params).map(([name, value]) => {
    const problem = about(name);
    return {
      name,
      value: value || '(empty)',
      // Avoids "undefined is undefined".
      problem: problem === `is ${value}` ? 'is not a real value' : problem,
    };
  });
  const missing = problems.flatMap((problem) => {
    const name = /^The parameter "([^"]+)" is missing$/.exec(problem)?.[1];
    return name ? [{ name, value: '(not sent)', problem: 'is missing' }] : [];
  });
  return [...missing, ...sent];
}

/** A command that repeats the call. Hidden values must be filled in first. */
export function curl(call: NetworkCall): string {
  const quote = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;
  const query = new URLSearchParams(call.params).toString();
  const type = call.requestHeaders?.['content-type'] ?? 'application/json';
  return [
    `curl -X ${call.method} ${quote(call.url + (query && `?${query}`))}`,
    ...(call.request ? [`-H ${quote(`Content-Type: ${type}`)} -d ${quote(call.request)}`] : []),
  ].join(' ');
}

export const resultOf = (call: NetworkCall): string =>
  call.status
    ? [call.status, call.statusText].filter(Boolean).join(' ')
    : call.response
      ? 'Answered'
      : 'No answer seen';

export const shorten = (text: string, limit = 1_500) =>
  text.length > limit ? `${text.slice(0, limit)}\n… shortened, ${text.length} characters` : text;

function describeCall(call: NetworkCall, number: number): string {
  const params = listParams(call);
  return [
    `${number}. ${call.name ?? 'Other call'}${call.about ? ` (${call.about})` : ''}`,
    `${call.kind} ${call.method} ${call.url}`,
    `Result: ${resultOf(call)}${call.ms === undefined ? '' : `, ${call.ms} ms`}, ${call.at.toFixed(1)} seconds after the start`,
    ...call.problems.map((problem) => `Problem: ${problem}`),
    ...(params.length ? ['Parameters:'] : []),
    ...params.map(
      ({ name, value, problem }) => `  ${name} = ${value}${problem ? `   <-- ${problem}` : ''}`,
    ),
    ...(call.request ? ['Request body:', shorten(call.request)] : []),
    'Response:',
    call.response ? shorten(call.response) : 'No body',
    ...(call.kind === 'HTTP' ? ['Repeat it with:', curl(call)] : []),
  ].join('\n');
}

export interface ReportFacts {
  id: string;
  title: string;
  /** One plain sentence. */
  reason: string;
  error?: string;
  /** Environment, version, player and so on. */
  facts: [string, string | undefined][];
}

/** Text to paste into a bug report. */
export function developerReport(test: ReportFacts, details: TestDetails): string {
  const suspects = findSuspects(details.calls).slice(0, 5);
  const stop = stoppedAt(details.steps);
  const step = details.steps[stop]?.title;
  const pages = details.pages ?? [];
  return [
    `${test.id}: ${test.title}`,
    `What went wrong: ${test.reason}`,
    [
      ...test.facts.flatMap(([name, value]) => (value ? [`${name}: ${value}`] : [])),
      ...(step ? [`Failed step: ${step}`] : []),
      ...(pages.length ? [`Page: ${pages.at(-1)}`] : []),
    ].join('\n'),
    ...(details.steps.length
      ? [
          'STEPS THAT WERE DONE',
          details.steps
            .map(
              ({ title, failed, level = 0 }, index) =>
                `${'  '.repeat(level)}- ${title}${index === stop ? '   <-- stopped here' : failed ? '   (failed)' : ''}`,
            )
            .join('\n'),
        ]
      : []),
    ...(suspects.length
      ? ['CALLS TO CHECK FIRST', ...suspects.map((call, index) => describeCall(call, index + 1))]
      : [`No call had a visible problem. Check the last calls in ${appName}.`]),
    ...(details.console.length
      ? ['BROWSER CONSOLE ERRORS', details.console.slice(0, 10).join('\n')]
      : []),
    ...(test.error ? ['TEST ERROR', shorten(test.error)] : []),
  ].join('\n\n');
}
