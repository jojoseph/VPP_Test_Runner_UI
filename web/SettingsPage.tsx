import { Fragment, useState, type ReactNode } from 'react';
import { launchNames, type LaunchType } from '../src/area.ts';
import { launchChoices, launchForms, launchOfSetting } from './launch-forms.ts';
import { LanguagePicker } from './Languages.tsx';
import type { AppState } from '../src/server.ts';
import {
  findProblem,
  limitOf,
  maxRetries,
  withoutFullUrls,
  type SettingName,
  type Settings,
} from '../src/settings-rules.ts';

export const settingNames: Record<SettingName, string> = {
  environment: 'Environment',
  languages: 'Languages',
  launcherUrl: 'Launcher URL',
  playerId: 'Player ID',
  currency: 'Currency',
  jurisdiction: 'Jurisdiction',
  balanceSymbol: 'Balance symbol',
  appVersion: 'Application version',
  walletUrl: 'Wallet URL',
  singlePlayerId: 'Single Game player ID',
  singleCurrency: 'Single Game currency',
  singleCountry: 'Country',
  singleGameId: 'Game ID',
  singleOperatorId: 'Operator ID',
  singleDevice: 'Client type',
  singleMinStake: 'Expected Min Stake',
  singleMaxStake: 'Expected Max Stake',
  singleDefaultStake: 'Expected Default Stake',
  multiGameUrl: 'Full Multi Game URL',
  singleGameUrl: 'Full Single Game URL',
  browsers: 'Browsers at the same time',
  tabs: 'Parallel tabs in one browser',
  retries: 'Retries for a failed test',
  headed: 'Show the browser',
};

/** Hides the end of a full game URL, which holds a session. */
export const showValue = (name: string, value: unknown): string =>
  name.endsWith('GameUrl')
    ? `${String(value).split(/[?#]/)[0]}`
    : name === 'languages'
      ? String(value).replaceAll(',', ', ')
      : String(value);

/** Entered URLs belong to the environment that was chosen before. */
export function withoutUrls(settings: Settings): Settings {
  const { launcherUrl: _launcher, walletUrl: _wallet, ...rest } = withoutFullUrls(settings);
  return rest;
}

/** The values that are used for empty fields. */
export function savedFor(
  state: AppState,
  settings: Settings,
): Required<Omit<Settings, 'headed'>> & { headed: string } {
  const saved = state.savedValues;
  return {
    environment: saved?.environment ?? '',
    languages: 'Usual language of the game',
    launcherUrl:
      (settings.environment ? saved?.launcherUrls[settings.environment] : saved?.launcherUrl) ?? '',
    playerId: saved?.playerId ?? '',
    currency: saved?.currency ?? '',
    jurisdiction: saved?.jurisdiction ?? '',
    balanceSymbol: saved?.balanceSymbol ?? '',
    appVersion: 'Found automatically',
    walletUrl:
      (settings.environment ? saved?.walletUrls?.[settings.environment] : saved?.walletUrl) ?? '',
    singlePlayerId: saved?.singlePlayerId ?? '',
    singleCurrency: saved?.singleCurrency ?? '',
    singleCountry: saved?.singleCountry ?? '',
    singleGameId: saved?.singleGameId ?? '',
    singleOperatorId: saved?.singleOperatorId ?? '',
    singleDevice: saved?.singleDevice ?? '',
    singleMinStake: saved?.singleMinStake ?? '',
    singleMaxStake: saved?.singleMaxStake ?? '',
    singleDefaultStake: saved?.singleDefaultStake ?? '',
    multiGameUrl: 'Created for each test',
    singleGameUrl: 'Created for each test',
    browsers: 1,
    tabs: 1,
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
  /** The launch type to start with. */
  start: LaunchType;
  children: ReactNode;
}

export function SettingsPage(props: Props) {
  const { state, settings, setSettings, suiteName, changed, onSave, start, children } = props;
  const [launch, setLaunch] = useState(start);
  const saved = savedFor(state, settings);
  const problem = findProblem(state.limits, settings);

  function change(name: SettingName, value: string) {
    const { [name]: _old, ...others } = settings;
    const rest: Settings = name === 'environment' ? withoutUrls(others) : others;
    if (!value) return setSettings(rest);
    const isNumber = name === 'browsers' || name === 'tabs' || name === 'retries';
    setSettings({ ...rest, [name]: isNumber ? Number(value) : value });
  }

  function field(
    name: Exclude<SettingName, 'headed' | 'languages'>,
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
      <div className={name.endsWith('Url') ? 'w' : undefined}>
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
            maxLength={limitOf(name)}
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

  /** Values of the other launch types are left out, so that nobody mixes them up. */
  const shownNames = (Object.keys(settingNames) as SettingName[]).filter((name) => {
    const owner = launchOfSetting(name);
    return !owner || owner === launch;
  });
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
          {field('appVersion', undefined, 'Shown in the results, with the version that was found')}
          {state.limits.languages.length > 0 && (
            <LanguagePicker
              languages={state.limits.languages}
              value={settings.languages}
              onChange={(value) => change('languages', value ?? '')}
            />
          )}
          {problem?.field === 'languages' && <small className="err w">{problem.message}</small>}
          <h3>How the game is launched</h3>
          <div className="launches w" role="group" aria-label="Launch type to set up">
            {launchChoices.map(({ type, name, about }) => {
              const entered = launchForms[type].fields.filter(
                (item) => settings[item.name] !== undefined,
              ).length;
              const isWrong = !!problem?.field && launchOfSetting(problem.field) === type;
              return (
                <button
                  type="button"
                  key={type}
                  aria-pressed={launch === type}
                  onClick={() => setLaunch(type)}
                >
                  <b>{name}</b>
                  <span>{about}</span>
                  {isWrong ? (
                    <span className="err">A value needs your attention</span>
                  ) : (
                    entered > 0 && <span>{entered} entered here</span>
                  )}
                </button>
              );
            })}
          </div>
          {launchForms[launch].fields.map(({ name, options, help }) => (
            <Fragment key={name}>{field(name, options, help)}</Fragment>
          ))}
          <h3>Run options</h3>
          {field(
            'browsers',
            upTo(1, state.limits.maxBrowsers),
            `QA supports ${state.limits.maxBrowsers} at most, across all PCs`,
          )}
          {field(
            'tabs',
            upTo(1, state.limits.maxTabs),
            'Faster: tests run together in one browser, each with its own player',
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
          <p className="muted">For {launchNames[launch]} tests</p>
          <dl>
            {shownNames.map((name) => {
              const entered = settings[name] !== undefined;
              const value =
                name === 'headed' && settings.headed ? 'Yes' : (settings[name] ?? saved[name]);
              return (
                <div key={name}>
                  <dt>{settingNames[name]}</dt>
                  <dd>
                    {name === 'environment' ? String(value).toUpperCase() : showValue(name, value)}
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
