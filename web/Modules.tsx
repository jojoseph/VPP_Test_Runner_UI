import { Fragment, useState } from 'react';
import { apiPrefix, launchNames, launchTypes } from '../src/area.ts';
import type { BetResult, NetworkCall, TestDetails } from '../src/details.ts';
import { curl, developerReport, findSuspects, listParams, resultOf } from '../src/dev-report.ts';
import type { SavedResult } from '../src/result-store.ts';
import { appsOf, keyOf } from '../src/results.ts';
import { numberSteps, reproduce, reproductionText } from '../src/reproduce.ts';
import { stoppedAt, type ShownStep } from '../src/steps.ts';
import { languageName, type Language } from './Languages.tsx';
import {
  dateTime,
  duration,
  moduleSummary,
  resultsByArea,
  shortReason,
  statusOrder,
} from '../src/summary.ts';
import { getDetails, pictureAddress } from './api.ts';
import { capital, plural } from './text.ts';

const css = (status: string) => status.replace(' ', '-');
type ShownTest = SavedResult['tests'][number];

export function Bets({ bets, languages }: { bets: BetResult[]; languages: Language[] }) {
  const spoken = bets.some((bet) => bet.language);
  const placed = bets.filter((bet) => bet.placed);
  const total = placed.flatMap((bet) => bet.stakes).reduce((sum, stake) => sum + stake, 0);
  return (
    <section className="card" aria-label="Bets placed">
      <h3>Bets placed</h3>
      <p className="muted">
        Placed and confirmed in {placed.length} of {bets.length} games. Total stake{' '}
        {total.toFixed(2)}.
      </p>
      <table>
        <thead>
          <tr>
            <th>Game</th>
            <th>Sub game</th>
            <th>Launch</th>
            {spoken && <th>Language</th>}
            <th>Stakes</th>
            <th>Result</th>
          </tr>
        </thead>
        <tbody>
          {bets.map((bet) => (
            <tr key={`${bet.launch} ${bet.language} ${bet.game} ${bet.subGame}`}>
              <td>{bet.game}</td>
              <td>{bet.subGame || '–'}</td>
              <td>{launchNames[bet.launch ?? 'multi']}</td>
              {spoken && <td>{languageName(languages, bet.language ?? '')}</td>}
              <td className="stakes">
                {bet.stakes.map((stake) => stake.toFixed(2)).join(' + ') || '–'}
              </td>
              <td>
                <span
                  className={`key ${bet.placed ? 'passed' : /^(Down|Blocked)/.test(bet.note) ? 'skipped' : 'failed'}`}
                >
                  {bet.placed ? ['Placed', bet.note].filter(Boolean).join('. ') : bet.note}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Headers({ title, values }: { title: string; values?: Record<string, string> }) {
  const list = Object.entries(values ?? {});
  if (!list.length) return null;
  return (
    <details>
      <summary>
        {title} ({list.length})
      </summary>
      <table>
        <tbody>
          {list.map(([name, value]) => (
            <tr key={name}>
              <td>{name}</td>
              <td>{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function Call({ call, open }: { call: NetworkCall; open?: boolean }) {
  const { pathname, host } = new URL(call.url);
  const wrong = call.problems.length > 0;
  const params = listParams(call);
  const { timing } = call;
  return (
    <details className={`call ${wrong ? 'wrong' : ''}`} open={open}>
      <summary>
        <b>{call.method}</b> {call.name && <strong>{call.name}</strong>}{' '}
        <span>{call.kind === 'WebSocket' ? 'WebSocket message' : pathname}</span>
        <small>
          {resultOf(call)}
          {call.ms !== undefined && `, ${call.ms.toLocaleString('en-GB')} ms`}
        </small>
        {wrong && <em>{call.problems.join('. ')}</em>}
      </summary>
      <p className="muted">
        {call.about && `${call.about}. `}
        {host}
        {call.kind === 'WebSocket' && pathname}, {call.at.toFixed(1)} seconds after the start
        {timing &&
          `. Connect ${timing.connect} ms, wait ${timing.wait} ms, download ${timing.download} ms`}
        {call.size !== undefined && `. ${call.size.toLocaleString('en-GB')} characters`}
      </p>
      {params.length > 0 && (
        <>
          <h5>Parameters</h5>
          <table>
            <tbody>
              {params.map(({ name, value, problem }) => (
                <tr key={name} className={problem ? 'err' : undefined}>
                  <td>{name}</td>
                  <td>
                    {value}
                    {problem && <em> {problem}</em>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <h5>Request</h5>
      <pre>{call.request || 'No body'}</pre>
      <h5>Response</h5>
      <pre>{call.response || 'No body'}</pre>
      <Headers title="Request headers" values={call.requestHeaders} />
      <Headers title="Response headers" values={call.responseHeaders} />
      {call.kind === 'HTTP' && (
        <button onClick={() => void navigator.clipboard.writeText(curl(call))}>Copy as cURL</button>
      )}
    </details>
  );
}

/** What the test did, in order. A failed test shows where it stopped. */
function Steps({ steps, reason }: { steps: ShownStep[]; reason?: string }) {
  const stop = reason === undefined ? -1 : stoppedAt(steps);
  const numbers = numberSteps(steps);
  return (
    <ol className="steps">
      {steps.map(({ title, seconds, failed, level = 0 }, index) => (
        <li
          key={index}
          className={failed ? 'bad' : 'good'}
          style={{ marginLeft: `${Math.min(level, 4) * 24}px` }}
        >
          <i aria-hidden="true">{failed ? '✕' : '✓'}</i>
          <span>
            {numbers[index]}. {title}
            {index === stop && (
              <em>
                <b>The test stopped here.</b> {reason}
              </em>
            )}
          </span>
          <small>
            {failed ? 'Failed' : 'Done'}, {seconds < 1 ? 'under 1 sec' : duration(seconds)}
          </small>
        </li>
      ))}
    </ol>
  );
}

/** What to do by hand to see the same fault, ready to paste into a bug report. */
function Reproduce({
  slot,
  result,
  test,
  steps,
  pictures,
  language,
}: {
  slot: string;
  pictures: string[];
  result: SavedResult;
  test: ShownTest;
  steps: ShownStep[];
  language?: string;
}) {
  const [copied, setCopied] = useState(false);
  const report = reproduce(result, test, steps, language);
  async function copy() {
    await navigator.clipboard.writeText(reproductionText(report));
    setCopied(true);
  }
  return (
    <div className="reproduce" role="group" aria-label={`Steps to reproduce, ${keyOf(test)}`}>
      <div className="row">
        <h4>What went wrong</h4>
        <span className="push" />
        <button onClick={() => void copy()}>{copied ? 'Copied' : 'Copy steps'}</button>
      </div>
      <dl>
        <dt>Expected result</dt>
        <dd>{report.expected}</dd>
        <dt>Actual result</dt>
        <dd className="err">{report.actual}</dd>
      </dl>
      <div className={pictures.length > 1 ? 'pictures many' : 'pictures'}>
        {pictures.map((caption, index) => (
          <Picture
            key={index}
            address={pictureAddress(slot, keyOf(test), index)}
            caption={caption}
          />
        ))}
      </div>
      <h4>Steps to reproduce</h4>
      <ol className="hand">
        {report.steps.map(({ title, details }, index) => (
          <li key={index}>
            {title}
            {details.length > 0 && (
              <ul>
                {details.map((detail, part) => (
                  <li key={part}>{detail}</li>
                ))}
              </ul>
            )}
            {index === report.steps.length - 1 && <em>The fault is seen here.</em>}
          </li>
        ))}
      </ol>
      <h4>Test details</h4>
      <dl className="facts">
        {report.before.map(([name, value]) => (
          <Fragment key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </Fragment>
        ))}
      </dl>
      <details>
        <summary>Everything the test did, with its checks</summary>
        <Steps steps={steps} reason={report.actual} />
      </details>
    </div>
  );
}

/** The place of the error, ready to paste into a bug report. */
function Picture({ address, caption }: { address: string; caption: string }) {
  const [state, setState] = useState('Copy picture');
  async function copy() {
    try {
      const image = await (await fetch(address)).blob();
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': image })]);
      setState('Copied');
    } catch {
      setState('Not copied. Open the picture and save it');
    }
  }
  return (
    <figure>
      <a href={address} target="_blank" rel="noreferrer" title="Open the picture in full size">
        <img src={address} alt={`Picture of the error. ${caption}`} />
      </a>
      <figcaption className="row">
        <span>{caption}</span>
        <span className="push" />
        <button onClick={() => void copy()}>{state}</button>
      </figcaption>
    </figure>
  );
}

/** Everything that a developer needs, with the most likely cause first. */
function ForDevelopers({
  result,
  test,
  details,
}: {
  result: SavedResult;
  test: ShownTest;
  details: TestDetails;
}) {
  const [copied, setCopied] = useState(false);
  const suspects = findSuspects(details.calls).slice(0, 5);
  const step = details.steps[stoppedAt(details.steps)];
  const page = details.pages?.at(-1);
  const app = appsOf(result)[test.launch ?? 'multi'];
  async function copy() {
    const text = developerReport(
      {
        id: test.id,
        title: capital(test.title),
        reason: shortReason(test.error),
        error: test.error,
        facts: [
          ['Launch', `${launchNames[test.launch ?? 'multi']} Launch`],
          ['Language', test.language],
          ['Environment', result.environment.toUpperCase()],
          ['Application version', app?.version],
          ['Game server', app?.server],
          ['Player', app?.player],
          ['Browser', app?.browser],
          ['Run started', dateTime(result.startedAt)],
        ],
      },
      details,
    );
    await navigator.clipboard.writeText(text);
    setCopied(true);
  }
  return (
    <div className="developers" role="group" aria-label={`For developers, ${keyOf(test)}`}>
      <div className="row">
        <h4>For developers</h4>
        <span className="push" />
        <button onClick={() => void copy()}>{copied ? 'Copied' : 'Copy report'}</button>
      </div>
      <dl>
        <dt>What went wrong</dt>
        <dd>{shortReason(test.error)}</dd>
        {step && (
          <>
            <dt>Failed step</dt>
            <dd>{step.title}</dd>
          </>
        )}
        {page && (
          <>
            <dt>Page</dt>
            <dd>{page}</dd>
          </>
        )}
      </dl>
      <h5>{suspects.length ? 'Check these calls first' : 'No call had a visible problem'}</h5>
      {suspects.map((call, index) => (
        <Call key={index} call={call} open={!index} />
      ))}
      <details>
        <summary>Full test error</summary>
        <pre>{test.error}</pre>
      </details>
    </div>
  );
}

function Test({
  slot,
  result,
  test,
  languages,
}: {
  slot: string;
  result: SavedResult;
  test: ShownTest;
  languages: Language[];
}) {
  const [details, setDetails] = useState<TestDetails>();
  const [error, setError] = useState('');
  const [onlyWrong, setOnlyWrong] = useState(false);
  const failed = test.status === 'failed';
  const load = () => {
    if (!details) getDetails(slot, keyOf(test)).then(setDetails, (e: Error) => setError(e.message));
  };
  const calls = details?.calls.filter((call) => !onlyWrong || call.problems.length) ?? [];
  return (
    <details className="test" onToggle={(event) => event.currentTarget.open && load()}>
      <summary>
        <span className={`key ${css(test.status)}`}>{test.id}</span>
        <span>
          {capital(test.title)}
          {test.language && <b className="language">{languageName(languages, test.language)}</b>}
        </span>
        <small>
          {capital(test.status)}, {duration(test.seconds)}
          {test.calls && `, ${plural(test.calls.total, 'API call')}`}
          {!!test.calls?.problems && <em> {plural(test.calls.problems, 'possible problem')}</em>}
        </small>
        {failed && <span className="err reason">{shortReason(test.error)}</span>}
      </summary>
      {error && (
        <>
          <p className="muted">{error}</p>
          {failed && <pre>{test.error}</pre>}
        </>
      )}
      {details && (
        <>
          {details.steps.length > 0 &&
            (failed ? (
              <Reproduce
                slot={slot}
                pictures={details.pictures ?? []}
                result={result}
                test={test}
                steps={details.steps}
                language={test.language && languageName(languages, test.language)}
              />
            ) : (
              <>
                <h4>Steps</h4>
                <Steps steps={details.steps} />
              </>
            ))}
          {failed && <ForDevelopers result={result} test={test} details={details} />}
          {details.notes.length > 0 && <p className="muted">{details.notes.join('. ')}</p>}
          {!!details.pages?.length && (
            <>
              <h4>Pages opened</h4>
              <ol className="pages">
                {details.pages.map((address, index) => (
                  <li key={index}>{address}</li>
                ))}
              </ol>
            </>
          )}
          {details.console.length > 0 && (
            <>
              <h4>Browser console errors</h4>
              <pre>{details.console.join('\n')}</pre>
            </>
          )}
          <h4>All API calls</h4>
          <label>
            <input
              type="checkbox"
              checked={onlyWrong}
              onChange={(event) => setOnlyWrong(event.target.checked)}
            />{' '}
            Only calls with a possible problem
          </label>
          {calls.map((call, index) => (
            <Call key={index} call={call} />
          ))}
          {!calls.length && <p className="muted">No calls to show.</p>}
          {details.leftOut > 0 && <p className="muted">{details.leftOut} more were left out.</p>}
        </>
      )}
    </details>
  );
}

/** Failed tests first, because they need attention. */
export function FailedTests({
  slot,
  result,
  languages,
}: {
  slot: string;
  result: SavedResult;
  languages: Language[];
}) {
  const failed = result.tests.filter((test) => test.status === 'failed');
  if (!failed.length) return result.state === 'finished' ? <p>No tests failed.</p> : null;
  return (
    <section className="card modules failures" aria-label="Failed tests">
      <h3>Failed tests</h3>
      <p className="muted">
        Open a test for the steps to reproduce it by hand, and the calls to check.
      </p>
      {failed.slice(0, 200).map((test) => (
        <Test key={keyOf(test)} slot={slot} result={result} test={test} languages={languages} />
      ))}
      {failed.length > 200 && (
        <p className="muted">The first 200 are shown. The PDF lists them all.</p>
      )}
    </section>
  );
}

interface Props {
  slot: string;
  result: SavedResult;
  about: Record<string, string>;
  languages: Language[];
}

/** What each module checks and how it went. API tests come under their own heading. */
export function Modules({ slot, result, about, languages }: Props) {
  const all = resultsByArea(result);
  const groups = launchTypes
    .flatMap((type) => {
      const own = all.filter(({ tests }) => (tests[0].launch ?? 'multi') === type);
      const isApi = ({ area }: (typeof all)[number]) => area.startsWith(apiPrefix);
      return [
        { title: `${launchNames[type]} tests`, areas: own.filter((item) => !isApi(item)) },
        { title: `${launchNames[type]} API tests`, areas: own.filter(isApi) },
      ];
    })
    .filter((group) => group.areas.length);
  return groups.map(({ title, areas }) => (
    <section className="modules" key={title} aria-label={title}>
      <h3>{title}</h3>
      {areas.map(({ area, counts, tests }) => (
        <div className="card" key={area}>
          <h4>{area.replace(apiPrefix, '')}</h4>
          {about[area] && <p className="muted">{about[area]}</p>}
          <div className="split" aria-hidden="true">
            {statusOrder
              .filter((status) => counts[status])
              .map((status) => (
                <i
                  key={status}
                  className={css(status)}
                  style={{ flex: counts[status] }}
                  title={`${counts[status]} ${status}`}
                />
              ))}
          </div>
          <p>{moduleSummary(tests)}</p>
          {tests.map((test) => (
            <Test key={keyOf(test)} slot={slot} result={result} test={test} languages={languages} />
          ))}
        </div>
      ))}
    </section>
  ));
}
