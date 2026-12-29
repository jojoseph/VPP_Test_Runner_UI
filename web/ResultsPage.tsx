import { useEffect, useState } from 'react';
import type { SavedResult } from '../src/result-store.ts';
import type { AppState } from '../src/server.ts';
import { noSuite, type Status } from '../src/results.ts';
import { dateTime, duration, shortReason, statusOrder } from '../src/summary.ts';
import { getResult, post } from './api.ts';
import { Bets, Modules } from './Modules.tsx';
import { Details, Games, Ring, Slowest } from './ResultDetails.tsx';
import { capital, plural } from './text.ts';

const css = (status: Status) => status.replace(' ', '-');

function Split({ counts, live }: { counts: Record<Status, number>; live?: boolean }) {
  const shown = statusOrder.filter((status) => counts[status]);
  return (
    <div>
      <div className="split" aria-hidden="true">
        {shown.map((status) => (
          <i
            key={status}
            className={css(status)}
            style={{ flex: counts[status] }}
            title={`${counts[status].toLocaleString('en-GB')} ${status}`}
          />
        ))}
      </div>
      <div className="keys">
        {shown.map((status) => (
          <span key={status} className={`key ${css(status)}`}>
            <b>{counts[status].toLocaleString('en-GB')}</b>{' '}
            {live && status === 'not run' ? 'to do' : status}
          </span>
        ))}
      </div>
    </div>
  );
}

interface Props {
  state: AppState;
  slot: string;
  setSlot: (slot: string) => void;
  tell: (message: string) => void;
  onSelectFailed: (result: SavedResult) => void;
  onPdf: (path: string, name: string, body?: object) => Promise<void>;
}

export function ResultsPage({ state, slot, setSlot, tell, onSelectFailed, onPdf }: Props) {
  const { run, runError } = state;
  const startedAt = state.results.find((item) => item.slot === slot)?.startedAt;
  const [loaded, setLoaded] = useState<{ key: string; result: SavedResult }>();
  const [making, setMaking] = useState(false);
  const key = `${slot} ${startedAt}`;
  const result = startedAt && loaded?.key === key ? loaded.result : undefined;

  useEffect(() => {
    if (!startedAt) return;
    let current = true;
    getResult(slot).then(
      (answer) => current && setLoaded({ key, result: answer }),
      (error: Error) => current && tell(error.message),
    );
    return () => {
      current = false;
    };
    // "tell" is new on every draw and must not cause another request.
  }, [key]);

  async function openReport(name: 'html' | 'allure') {
    // Opened at once, because browsers block tabs that open after a wait.
    const tab = window.open('', '_blank');
    try {
      const { url } = await post<{ url: string }>(`reports/${name}`);
      if (tab) tab.location.href = url;
      else tell('Allow pop-ups for this page, then try again.');
    } catch (error) {
      tab?.close();
      tell((error as Error).message);
    }
  }

  const nameOf = (id: string) =>
    state.suites.find((suite) => suite.id === id)?.name ?? 'Runs without a suite';
  const slots = new Set([...state.results.map((item) => item.slot), slot]);
  const live = run?.slot === slot ? run : undefined;
  const failed = result?.tests.filter((test) => test.status === 'failed') ?? [];

  return (
    <section id="results">
      <div className="row">
        <div>
          <h2>{slot === noSuite ? 'Results' : `${nameOf(slot)} results`}</h2>
          {result && !live && (
            <p className="muted">
              {dateTime(result.startedAt)}, {result.environment.toUpperCase()},{' '}
              {plural(result.tests.length)}, {duration(result.seconds)}
              {result.source && `, ${result.source}`}
            </p>
          )}
        </div>
        <span className="push" />
        <select
          aria-label="Results for"
          value={slot}
          onChange={(event) => setSlot(event.target.value)}
        >
          {[...slots].map((id) => (
            <option key={id} value={id}>
              {nameOf(id)}
            </option>
          ))}
        </select>
        <button disabled={!failed.length || !!live} onClick={() => onSelectFailed(result!)}>
          Select failed tests
        </button>
        {(['html', 'allure'] as const).map((name) => (
          <button
            key={name}
            disabled={!!run}
            title="The latest run on this PC, in a new tab"
            onClick={() => void openReport(name)}
          >
            {name === 'html' ? 'Playwright report' : 'Allure report'}
          </button>
        ))}
        <button
          className="main"
          disabled={!result || !!live || making}
          onClick={async () => {
            setMaking(true);
            await onPdf(`results/${slot}/pdf`, `${nameOf(slot)} summary`);
            setMaking(false);
          }}
        >
          {making ? 'Making PDF…' : 'Summary PDF'}
        </button>
      </div>

      {run && (
        <div id="live">
          <div className="row">
            <b role="status">
              {!live && `${nameOf(run.slot)}: `}
              {run.state === 'starting'
                ? `Checking ${plural(run.total)}…`
                : run.state === 'stopping'
                  ? 'Stopping…'
                  : `${run.done} of ${run.total} done`}
            </b>
            <span className="push" />
            <button
              disabled={run.state === 'stopping'}
              onClick={() => post('runs/stop').catch((error: Error) => tell(error.message))}
            >
              Stop run
            </button>
          </div>
          <Split counts={run.counts} live />
        </div>
      )}
      {runError?.slot === slot && !run && (
        <p className="notice" role="alert">
          The run did not start. {runError.message}
        </p>
      )}

      {live ? null : !startedAt ? (
        <p className="empty">No results yet. Select tests and choose Run.</p>
      ) : !result ? (
        <p className="empty">Opening…</p>
      ) : (
        <>
          {result.state !== 'finished' && (
            <div className="notice">
              {result.state === 'stopped'
                ? 'This run was stopped before it finished.'
                : 'This run ended with a problem, so it may not be complete.'}
              {result.errors.length > 0 && <pre>{result.errors.join('\n')}</pre>}
            </div>
          )}
          <div className="head">
            <Ring result={result} />
            <div>
              <p className="muted">Passed, not counting skipped or not run</p>
              <Split counts={result.counts} />
            </div>
          </div>
          <Details result={result} />
          {result.games && <Games games={result.games} />}
          {result.bets && <Bets bets={result.bets} />}
          <Modules key={key} slot={slot} result={result} about={state.savedValues?.modules ?? {}} />
          <Slowest result={result} />
          {failed.length > 0 ? (
            <div className="failures">
              <div>
                <h3>Failed tests</h3>
                <table>
                  <thead>
                    <tr>
                      <th>Test</th>
                      <th>Title and reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {failed.slice(0, 200).map((test) => (
                      <tr key={test.id}>
                        <td>{test.id}</td>
                        <td>
                          {capital(test.title)}
                          <details>
                            <summary>{shortReason(test.error)}</summary>
                            <pre>{test.error}</pre>
                          </details>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {failed.length > 200 && (
                  <p className="muted">The first 200 are shown. The PDF lists them all.</p>
                )}
              </div>
            </div>
          ) : (
            result.state === 'finished' && <p>No tests failed.</p>
          )}
        </>
      )}
    </section>
  );
}
