import { useEffect, useState } from 'react';
import type { SavedResult } from '../src/result-store.ts';
import type { AppState } from '../src/server.ts';
import { noSuite, type Status } from '../src/results.ts';
import { appName } from '../src/app-name.ts';
import { dateTime, duration, endOf, fileTime, statusOrder } from '../src/summary.ts';
import { getResult, post } from './api.ts';
import { Bets, FailedTests, Modules } from './Modules.tsx';
import { Money } from './Money.tsx';
import { LanguageResults } from './Languages.tsx';
import { Details, Games, Ring, Slowest } from './ResultDetails.tsx';
import { plural } from './text.ts';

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
  const [making, setMaking] = useState('');
  const [language, setLanguage] = useState('');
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
      const { url } = await post<{ url: string }>(`reports/${slot}/${name}`);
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
  const spoken = result?.tests.some((test) => test.language === language);
  /** The result with only the tests of the language that was chosen. */
  const shown =
    result && spoken && language
      ? { ...result, tests: result.tests.filter((test) => test.language === language) }
      : result;
  const failed = result?.tests.filter((test) => test.status === 'failed') ?? [];

  return (
    <section id="results">
      <div className="row">
        <div>
          <h2>{slot === noSuite ? 'Results' : `${nameOf(slot)} results`}</h2>
          {result && !live && (
            <p className="muted">
              Run started {dateTime(result.startedAt)}, ended {dateTime(endOf(result))} (
              {duration(result.seconds)}). {result.environment.toUpperCase()},{' '}
              {plural(result.tests.length)}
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
            disabled={!result || !!run}
            title="The report of these results, in a new tab"
            onClick={() => void openReport(name)}
          >
            {name === 'html' ? 'Playwright report' : 'Allure report'}
          </button>
        ))}
        {(['summary', 'full'] as const).map((kind) => (
          <button
            key={kind}
            className={kind === 'full' ? 'main' : undefined}
            disabled={!result || !!live || !!making}
            title={
              kind === 'full'
                ? 'With pictures, steps and API calls of failed tests. For the team only'
                : 'Short, without players, addresses and technical details. For clients'
            }
            onClick={async () => {
              setMaking(kind);
              const name = slot === noSuite ? appName : nameOf(slot);
              await onPdf(
                `results/${slot}/pdf/${kind}`,
                `${name}${kind === 'full' ? ' full results' : ''} ${fileTime(result!.startedAt)}`,
              );
              setMaking('');
            }}
          >
            {making === kind ? 'Making PDF…' : kind === 'full' ? 'Full PDF' : 'Summary PDF'}
          </button>
        ))}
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
          <LanguageResults
            result={result}
            languages={state.limits.languages}
            chosen={spoken ? language : ''}
            choose={setLanguage}
          />
          <FailedTests
            key={`failed ${key}`}
            slot={slot}
            result={shown!}
            languages={state.limits.languages}
          />
          <Details result={result} />
          {result.games && <Games games={result.games} />}
          {result.bets && <Bets bets={result.bets} languages={state.limits.languages} />}
          {result.money && <Money rows={result.money} languages={state.limits.languages} />}
          <Modules
            key={key}
            slot={slot}
            result={shown!}
            about={state.savedValues?.modules ?? {}}
            languages={state.limits.languages}
          />
          <Slowest result={result} />
        </>
      )}
    </section>
  );
}
