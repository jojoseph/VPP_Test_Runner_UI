// The parts that only the full PDF has: failed tests with pictures, steps and API calls.
import { launchNames } from './area.ts';
import type { MoneyRow, NetworkCall, TestDetails } from './details.ts';
import { findSuspects, listParams, resultOf, shorten } from './dev-report.ts';
import { capital, safe, table } from './html.ts';
import { moneyCells, moneyColumns, moneyNotes, moneyTotals } from './money.ts';
import { reproduce } from './reproduce.ts';
import type { SavedResult } from './result-store.ts';
import { keyOf } from './results.ts';
import { duration, moduleSummary, resultsByArea, slowest } from './summary.ts';

/** What was saved next to the result. The key names the test and its language. */
export interface FullDetails {
  read: (key: string) => TestDetails | undefined;
  picture: (key: string, index: number) => Buffer | undefined;
  /** What each module checks. */
  about: Record<string, string>;
}

/** More would make a file that is too large to send. The app still has them all. */
const maxTests = 60;
const maxCalls = 40;
const maxText = 800;

/** On fewer lines, so that a test does not fill many pages. */
const compact = (text?: string) => text?.replace(/\s*\n\s*/g, ' ');

const block = (title: string, text?: string) =>
  text ? `<h5>${title}</h5><pre>${safe(shorten(text, maxText))}</pre>` : '';

function callHtml(call: NetworkCall): string {
  const params = listParams(call);
  const time = call.ms === undefined ? '' : `, ${call.ms} ms`;
  return `<div class="call"><h4>${safe(call.name ?? 'Other call')}</h4>
    <p>${call.about ? `${safe(call.about)}. ` : ''}<b>${safe(call.method)}</b> ${safe(call.url)}</p>
    <p>Result: <b>${safe(resultOf(call))}</b>${time}, ${call.at.toFixed(1)} seconds after the start</p>
    ${call.problems.length ? `<p class="bad">${safe(call.problems.join('. '))}</p>` : ''}
    ${
      params.length
        ? table(
            ['Parameter', 'Value', 'Problem'],
            params.map(({ name, value, problem }) => [name, shorten(value, 200), problem ?? '']),
          )
        : ''
    }
    ${block('Request', compact(call.request))}${block('Response', compact(call.response))}</div>`;
}

/** The calls of the game itself. Equal calls are one line. */
function callsTable(calls: NetworkCall[]): string {
  const own = calls.filter((call) => call.name);
  const groups = [
    ...Map.groupBy(own, (call) => [call.name, call.method, call.url, resultOf(call)].join(' ')),
  ].map(([, same]) => same);
  if (!groups.length) return '<p>No API calls of the game were recorded.</p>';
  const rows = groups.slice(0, maxCalls).map((same) => {
    const [call] = same;
    const times = same.flatMap(({ ms }) => (ms === undefined ? [] : [ms]));
    return [
      call.name!,
      `${call.method} ${new URL(call.url).pathname}`,
      same.length,
      resultOf(call),
      times.length ? `${Math.max(...times)} ms` : '',
    ];
  });
  const more = groups.length - rows.length;
  return (
    table(['Call', 'Address', 'Times', 'Result', 'Slowest'], rows) +
    (more > 0 ? `<p>${more} more are in the app.</p>` : '')
  );
}

function failedTest(
  result: SavedResult,
  test: SavedResult['tests'][number],
  { read, picture }: FullDetails,
  language?: string,
): string {
  const key = keyOf(test);
  const details = read(key);
  const report = reproduce(result, test, details?.steps ?? [], language);
  const head = `<h2>${safe(report.title)}${language ? ` (${safe(language)})` : ''}</h2>
    <p><b>Expected result:</b> ${safe(report.expected)}</p>
    <p class="bad"><b>Actual result:</b> ${safe(report.actual)}</p>`;
  if (!details) {
    return `<section>${head}<p>The steps and API calls of this test were not saved.</p></section>`;
  }
  const pictures = (details.pictures ?? []).flatMap((caption, index) => {
    const image = picture(key, index);
    return image
      ? `<figure><img src="data:image/png;base64,${image.toString('base64')}"><figcaption>${safe(caption)}</figcaption></figure>`
      : [];
  });
  const steps = report.steps.map(
    ({ title, details: parts }) =>
      `<li>${safe(title)}${parts.length ? `<ul>${parts.map((part) => `<li>${safe(part)}</li>`).join('')}</ul>` : ''}</li>`,
  );
  const suspects = findSuspects(details.calls).slice(0, 5);
  return `<section>${head}
    <div class="pictures">${pictures.join('')}</div>
    ${steps.length ? `<h3>Steps to reproduce</h3><ol>${steps.join('')}</ol><p class="bad">The fault is seen at the last step.</p>` : ''}
    <h3>Test details</h3>${table(['Detail', 'Value'], report.before)}
    <h3>${suspects.length ? 'API calls to check first' : 'No API call had a visible problem'}</h3>
    ${suspects.map(callHtml).join('')}
    <h3>API calls of the game</h3>${callsTable(details.calls)}
    ${details.console.length ? `<h3>Browser console errors</h3><pre>${safe(shorten(details.console.slice(0, 10).join('\n')))}</pre>` : ''}
    ${test.error ? `<h3>Full test error</h3><pre>${safe(shorten(test.error))}</pre>` : ''}
  </section>`;
}

export function failedTestsHtml(
  result: SavedResult,
  full: FullDetails,
  languageName: (code: string) => string,
): string {
  const failed = result.tests.filter((test) => test.status === 'failed');
  const left = failed.length - maxTests;
  return (
    failed
      .slice(0, maxTests)
      .map((test) => failedTest(result, test, full, test.language && languageName(test.language)))
      .join('') +
    (left > 0 ? `<p class="note">${left} more failed tests are explained in the app.</p>` : '')
  );
}

function moneyHtml(rows: MoneyRow[], languageName: (code: string) => string): string {
  const cells = rows.flatMap((row) => {
    const { id, bet, values } = moneyCells(row);
    const test = row.language ? `${id}, ${languageName(row.language)}` : id;
    const problems = row.problems.length ? [`WRONG: ${row.problems.join('. ')}`] : [];
    return [[test, [...bet, ...problems].filter(Boolean).join('. '), ...values]];
  });
  const totals = moneyTotals(rows).map(({ bets, stakes, payouts, paid }) => [
    'Total',
    `Accepted bets: ${bets}`,
    '',
    stakes,
    payouts,
    '',
    '',
    '',
    paid,
    '',
    '',
  ]);
  const notes = moneyNotes(rows).map(
    ({ text, isWrong }) => `<p class="${isWrong ? 'bad' : 'note'}">${safe(text)}</p>`,
  );
  return `<h2>Money of the bets</h2>${notes.join('')}
    <div class="money">${table(moneyColumns, [...cells, ...totals])}</div>`;
}

/** Bets, modules and slow tests, as on the Results screen. */
export function otherResultsHtml(
  result: SavedResult,
  { about }: FullDetails,
  languageName: (code: string) => string,
): string {
  const { bets = [], money = [], errors } = result;
  const slow = slowest(result, 5);
  const start = (launch: 'multi' | 'single' | undefined) => launchNames[launch ?? 'multi'];
  return `${errors.length ? `<h2>Problems of the run</h2><pre>${safe(shorten(errors.join('\n')))}</pre>` : ''}
    ${
      bets.length
        ? `<h2>Bets placed</h2>${table(
            ['Game', 'Sub game', 'Launch', 'Language', 'Stakes', 'Result'],
            bets.map((bet) => [
              bet.game,
              bet.subGame || 'None',
              start(bet.launch),
              bet.language ? languageName(bet.language) : 'Default',
              bet.stakes.map((stake) => stake.toFixed(2)).join(' + ') || 'None',
              bet.placed ? ['Placed', bet.note].filter(Boolean).join('. ') : bet.note,
            ]),
          )}`
        : ''
    }
    ${money.length ? moneyHtml(money, languageName) : ''}
    <h2>Results by module</h2>${table(
      ['Module', 'Launch', 'What it checks', 'Result'],
      resultsByArea(result).map(({ area, tests }) => [
        area,
        start(tests[0].launch),
        about[area] ?? '',
        moduleSummary(tests),
      ]),
    )}
    ${
      slow.length
        ? `<h2>Slowest tests</h2>${table(
            ['Test', 'Title', 'Time'],
            slow.map((test) => [keyOf(test), capital(test.title), duration(test.seconds)]),
          )}`
        : ''
    }`;
}
