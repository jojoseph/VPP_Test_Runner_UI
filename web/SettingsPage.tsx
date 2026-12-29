import type { ReactNode } from 'react';
import type { AppState } from '../src/server.ts';
import { findProblem, maxRetries, type SettingName, type Settings } from '../src/settings-rules.ts';

export const settingNames: Record<SettingName, string> = {
  environment: 'Environment',
  launcherUrl: 'Launcher URL',
  playerId: 'Player ID',
  currency: 'Currency',
  jurisdiction: 'Jurisdiction',
  balanceSymbol: 'Balance symbol',
  appVersion: 'Application version',
  browsers: 'Browsers at the same time',
  retries: 'Retries for a failed test',
  headed: 'Show the browser',
};

/** The values that are used for empty fields. */
export function savedFor(
  state: AppState,
  settings: Settings,
): Required<Omit<Settings, 'headed'>> & { headed: string } {
  const saved = state.savedValues;
  return {
    environment: saved?.environment ?? '',
    launcherUrl:
      (settings.environment ? saved?.launcherUrls[settings.environment] : saved?.launcherUrl) ?? '',
    playerId: saved?.playerId ?? '',
    currency: saved?.currency ?? '',
    jurisdiction: saved?.jurisdiction ?? '',
    balanceSymbol: saved?.balanceSymbol ?? '',
    appVersion: 'Found automatically',
    browsers: 1,
    retries: 0,
    headed: 'No',
  };
}

interface Props {
  state: AppState;
  settings: Settings;
  setSettings: (settings: Settings) => void;
  suiteName?: string;
  changed: boolean;
  onSave: () => void;
  children: ReactNode;
}

export function SettingsPage(props: Props) {
  const { state, settings, setSettings, suiteName, changed, onSave, children } = props;
  const saved = savedFor(state, settings);
  const problem = findProblem(state.limits, settings);

  function change(name: SettingName, value: string) {
    const { [name]: _old, ...others } = settings;
    const rest: Settings = others;
    // An entered URL belongs to the environment that was chosen before.
    if (name === 'environment') delete rest.launcherUrl;
    if (!value) return setSettings(rest);
    const isNumber = name === 'browsers' || name === 'retries';
    setSettings({ ...rest, [name]: isNumber ? Number(value) : value });
  }

  function field(
    name: Exclude<SettingName, 'headed'>,
    options?: (string | number)[],
    help?: ReactNode,
  ) {
    const error = problem?.field === name ? problem.message : '';
    const show = (value: string | number) =>
      name === 'environment' ? String(value).toUpperCase() : value;
    const common = {
      id: name,
      value: settings[name] ?? '',
      'aria-invalid': !!error,
      'aria-describedby': `${name}-help`,
      onChange: (event: { target: { value: string } }) => change(name, event.target.value),
    };
    return (
      <div className={name === 'launcherUrl' ? 'w' : undefined}>
        <label htmlFor={name}>{settingNames[name]}</label>
        {options ? (
          <select {...common}>
            <option value="">Saved value ({show(saved[name])})</option>
            {options.map((option) => (
              <option key={option} value={option}>
                {show(option)}
              </option>
            ))}
          </select>
        ) : (
          <input
            {...common}
            maxLength={500}
            autoComplete="off"
            spellCheck={false}
            placeholder={String(saved[name])}
          />
        )}
        <small id={`${name}-help`} className={error ? 'err' : undefined}>
          {error || help}
        </small>
      </div>
    );
  }

  const upTo = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, index) => from + index);
  return (
    <section id="settings">
      <div className="row">
        <div>
          <h2>Settings</h2>
          <p className="muted">
            {suiteName
              ? `These settings belong to ${suiteName}${changed ? ' and are not saved yet' : ''}.`
              : 'These settings are used when no saved suite is open.'}
          </p>
          <p className="muted">
            Every field is optional. Leave one empty to use the saved value shown inside it.
          </p>
        </div>
        <span className="push" />
        <button disabled={!Object.keys(settings).length} onClick={() => setSettings({})}>
          Clear all
        </button>
        {suiteName && (
          <button className="main" disabled={!changed || !!problem} onClick={onSave}>
            Save changes
          </button>
        )}
      </div>
      <div className="cols">
        <form className="fields" onSubmit={(event) => event.preventDefault()}>
          <h3>Where to test</h3>
          {field('environment', state.limits.environments)}
          {field(
            'launcherUrl',
            undefined,
            `Approved addresses: ${state.limits.approvedOrigins.join(', ')}`,
          )}
          {field('appVersion', undefined, 'Shown in the results, with the version that was found')}
          <h3>Player</h3>
          {field('playerId')}
          {field('currency')}
          {field('jurisdiction')}
          {field('balanceSymbol')}
          <h3>Run options</h3>
          {field(
            'browsers',
            upTo(1, state.limits.maxBrowsers),
            `QA supports ${state.limits.maxBrowsers} at most, across all PCs`,
          )}
          {field('retries', upTo(0, maxRetries))}
          <label className="check w">
            <input
              type="checkbox"
              checked={!!settings.headed}
              onChange={(event) => {
                const { headed: _old, ...rest } = settings;
                setSettings(event.target.checked ? { ...rest, headed: true } : rest);
              }}
            />{' '}
            Show the browser while the tests run (headed mode)
          </label>
        </form>
        <aside>
          <h3>The next run will use</h3>
          <dl>
            {(Object.keys(settingNames) as SettingName[]).map((name) => {
              const entered = settings[name] !== undefined;
              const value =
                name === 'headed' && settings.headed ? 'Yes' : (settings[name] ?? saved[name]);
              return (
                <div key={name}>
                  <dt>{settingNames[name]}</dt>
                  <dd>
                    {name === 'environment' ? String(value).toUpperCase() : value}
                    <small>{entered ? 'Entered here' : 'Saved value'}</small>
                  </dd>
                </div>
              );
            })}
          </dl>
          {children}
        </aside>
      </div>
    </section>
  );
}
