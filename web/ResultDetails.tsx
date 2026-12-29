import { gameStates, versionOf, type GameState, type GameStatus } from '../src/details.ts';
import type { SavedResult } from '../src/result-store.ts';
import type { Status } from '../src/results.ts';
import { duration, passRate, slowest, statusOrder } from '../src/summary.ts';
import { capital } from './text.ts';

const css = (status: Status) => status.replace(' ', '-');

/** The pass rate, with one part of the ring for each status. */
export function Ring({ result }: { result: SavedResult }) {
  const shown = statusOrder.filter((status) => result.counts[status]);
  const total = result.tests.length || 1;
  const gap = shown.length > 1 ? 0.8 : 0;
  let start = 0;
  return (
    <div className="ring">
      <svg viewBox="0 0 120 120" aria-hidden="true">
        {shown.map((status) => {
          const share = (result.counts[status] / total) * 100;
          const from = start;
          start += share;
          return (
            <circle
              key={status}
              className={css(status)}
              cx="60"
              cy="60"
              r="52"
              pathLength="100"
              strokeDasharray={`${Math.max(share - gap, 0.4)} 100`}
              strokeDashoffset={-from}
            >
              <title>{`${result.counts[status]} ${status}`}</title>
            </circle>
          );
        })}
      </svg>
      <div className="big">{passRate(result)}</div>
    </div>
  );
}

export function Details({ result }: { result: SavedResult }) {
  const { app = {}, settings } = result;
  const version = versionOf(settings.appVersion, app.version);
  const player = [app.player, app.currency, app.jurisdiction].filter(Boolean).join(', ');
  const facts: [string, string | number | undefined][] = [
    ['Launcher', app.launcher ?? settings.launcherUrl],
    ['Game server', app.server],
    ['Player', player || settings.playerId],
    ['Browser', app.browser],
    ['Window size', app.screen],
    ['Computer', app.system],
    ['Node.js', app.node],
    ['Browsers at the same time', result.browsers ?? settings.browsers ?? 1],
    ['Retries', settings.retries ?? 0],
    ['Ran on', result.source ?? 'This PC'],
  ];
  return (
    <section className="card details" aria-label="Environment and version">
      <h3>Environment and version</h3>
      <div className="lead">
        <div>
          <span className="muted">Environment</span>
          <strong>{result.environment.toUpperCase()}</strong>
        </div>
        <div>
          <span className="muted">Application version</span>
          <strong>{version.text}</strong>
          {version.note && <small className="muted">{version.note}</small>}
        </div>
      </div>
      <dl>
        {facts
          .filter(([, value]) => value !== undefined && value !== '')
          .map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
    </section>
  );
}

const icons: Record<GameState, string> = { running: '✓', down: '✕', blocked: '!', missing: '?' };
const meanings: Record<GameState, string> = {
  running: 'It opens and shows events',
  down: 'The server has no events for it',
  blocked: 'The server has events, but the app does not show them',
  missing: 'It is needed but not offered',
};

export function Games({ games }: { games: GameStatus[] }) {
  const count = (state: GameState) => games.filter((item) => item.state === state).length;
  const shown = gameStates.filter(count);
  return (
    <section className="card" aria-label="Games and sub games">
      <h3>Games and sub games</h3>
      <div className="split" aria-hidden="true">
        {shown.map((state) => (
          <i
            key={state}
            className={state}
            style={{ flex: count(state) }}
            title={`${count(state)} ${state}`}
          />
        ))}
      </div>
      <div className="keys">
        {shown.map((state) => (
          <span key={state} className={`key ${state}`} title={meanings[state]}>
            <b>{count(state)}</b> {state}
          </span>
        ))}
      </div>
      <div className="games">
        {[...Map.groupBy(games, (item) => item.game)].map(([game, list]) => (
          <div key={game}>
            <h4>{game}</h4>
            <ul>
              {list.map((item) => (
                <li
                  key={item.id}
                  className={item.state}
                  title={`${item.id}: ${meanings[item.state]}`}
                >
                  <i aria-hidden="true">{icons[item.state]}</i>
                  <span>
                    {item.subGame}
                    {!item.needed && <em>Not needed</em>}
                  </span>
                  <small>{capital(item.state)}</small>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Slowest({ result }: { result: SavedResult }) {
  const tests = slowest(result, 6);
  if (!tests.length) return null;
  return (
    <section className="card" aria-label="Slowest tests">
      <h3>Slowest tests</h3>
      {tests.map((test) => (
        <div className="hb time" key={test.id} title={`${test.id}: ${capital(test.title)}`}>
          <span>{test.id}</span>
          <div>
            <i style={{ width: `${(test.seconds / tests[0].seconds) * 100}%` }} />
          </div>
          <b>{duration(test.seconds)}</b>
        </div>
      ))}
    </section>
  );
}
