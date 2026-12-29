import { useState } from 'react';
import { apiPrefix } from '../src/area.ts';
import type { BetResult, NetworkCall, TestDetails } from '../src/details.ts';
import type { SavedResult } from '../src/result-store.ts';
import {
  duration,
  moduleSummary,
  resultsByArea,
  shortReason,
  statusOrder,
} from '../src/summary.ts';
import { getDetails } from './api.ts';
import { capital, plural } from './text.ts';

const css = (status: string) => status.replace(' ', '-');
type ShownTest = SavedResult['tests'][number];

export function Bets({ bets }: { bets: BetResult[] }) {
  const placed = bets.filter((bet) => bet.placed);
  const total = placed.flatMap((bet) => bet.stakes).reduce((sum, stake) => sum + stake, 0);
  return (
    <section className="card" aria-label="Bets placed">
      <h3>Bets placed</h3>
      <p className="muted">
        Placed and found under Open in {placed.length} of {bets.length} sub games. Total stake{' '}
        {total.toFixed(2)}.
      </p>
      <table>
        <thead>
          <tr>
            <th>Game</th>
            <th>Sub game</th>
            <th>Stakes</th>
            <th>Result</th>
          </tr>
        </thead>
        <tbody>
          {bets.map((bet) => (
            <tr key={`${bet.game} ${bet.subGame}`}>
              <td>{bet.game}</td>
              <td>{bet.subGame}</td>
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

/** A command that repeats the call. Hidden values must be filled in first. */
function curl(call: NetworkCall): string {
  const quote = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;
  const query = new URLSearchParams(call.params).toString();
  return [
    `curl -X ${call.method} ${quote(call.url + (query && `?${query}`))}`,
    ...(call.request ? [`-H 'Content-Type: application/json' -d ${quote(call.request)}`] : []),
  ].join(' ');
}

function Call({ call }: { call: NetworkCall }) {
  const { pathname, host } = new URL(call.url);
  const wrong = call.problems.length > 0;
  const params = Object.entries(call.params);
  return (
    <details className={`call ${wrong ? 'wrong' : ''}`}>
      <summary>
        <b>{call.method}</b>{' '}
        <span>{call.kind === 'WebSocket' ? 'WebSocket message' : pathname}</span>
        <small>
          {call.status ?? (call.response ? 'Answered' : 'No answer seen')}
          {call.ms !== undefined && `, ${call.ms.toLocaleString('en-GB')} ms`}
        </small>
        {wrong && <em>{call.problems.join('. ')}</em>}
      </summary>
      <p className="muted">
        {host}
        {call.kind === 'WebSocket' && pathname}, {call.at.toFixed(1)} seconds after the start
      </p>
      {params.length > 0 && (
        <>
          <h5>Parameters</h5>
          <table>
            <tbody>
              {params.map(([name, value]) => (
                <tr
                  key={name}
                  className={/^(|undefined|null|NaN)$/.test(value) ? 'err' : undefined}
                >
                  <td>{name}</td>
                  <td>{value || '(empty)'}</td>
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
      {call.kind === 'HTTP' && (
        <button onClick={() => void navigator.clipboard.writeText(curl(call))}>Copy as cURL</button>
      )}
    </details>
  );
}

function Test({ slot, test }: { slot: string; test: ShownTest }) {
  const [details, setDetails] = useState<TestDetails>();
  const [error, setError] = useState('');
  const [onlyWrong, setOnlyWrong] = useState(!!test.calls?.problems);
  const load = () => {
    if (!details) getDetails(slot, test.id).then(setDetails, (e: Error) => setError(e.message));
  };
  const calls = details?.calls.filter((call) => !onlyWrong || call.problems.length) ?? [];
  return (
    <details className="test" onToggle={(event) => event.currentTarget.open && load()}>
      <summary>
        <span className={`key ${css(test.status)}`}>{test.id}</span>
        <span>{capital(test.title)}</span>
        <small>
          {capital(test.status)}, {duration(test.seconds)}
          {test.calls && `, ${plural(test.calls.total, 'API call')}`}
          {!!test.calls?.problems && <em> {plural(test.calls.problems, 'possible problem')}</em>}
        </small>
      </summary>
      {test.status === 'failed' && <p className="err">{shortReason(test.error)}</p>}
      {error && <p className="muted">{error}</p>}
      {details && (
        <>
          {details.steps.length > 0 && (
            <>
              <h4>Steps</h4>
              <ol>
                {details.steps.map((step, index) => (
                  <li key={index} className={step.failed ? 'err' : undefined}>
                    {step.title}, {duration(step.seconds)}
                    {step.failed && ', failed'}
                  </li>
                ))}
              </ol>
            </>
          )}
          {details.notes.length > 0 && <p className="muted">{details.notes.join('. ')}</p>}
          {details.console.length > 0 && (
            <>
              <h4>Browser console errors</h4>
              <pre>{details.console.join('\n')}</pre>
            </>
          )}
          <h4>API calls</h4>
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

interface Props {
  slot: string;
  result: SavedResult;
  about: Record<string, string>;
}

/** What each module checks and how it went. API tests come under their own heading. */
export function Modules({ slot, result, about }: Props) {
  const all = resultsByArea(result);
  const groups = [
    { title: 'Game tests', areas: all.filter(({ area }) => !area.startsWith(apiPrefix)) },
    { title: 'API tests', areas: all.filter(({ area }) => area.startsWith(apiPrefix)) },
  ].filter((group) => group.areas.length);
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
            <Test key={test.id} slot={slot} test={test} />
          ))}
        </div>
      ))}
    </section>
  ));
}
