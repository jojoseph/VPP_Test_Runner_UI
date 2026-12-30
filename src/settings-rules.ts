// Rules for settings. Used by both the service and the screens.
import type { Project } from './project.ts';

/** What the user entered. Every field is optional. */
export interface Settings {
  environment?: string;
  launcherUrl?: string;
  playerId?: string;
  currency?: string;
  jurisdiction?: string;
  balanceSymbol?: string;
  /** Codes with commas between them, such as "es-ES,el-GR". Every test runs once in each. */
  languages?: string;
  /** Only for the results. The version that is tested depends on the environment. */
  appVersion?: string;
  /** Single Game Launch. */
  walletUrl?: string;
  singlePlayerId?: string;
  singleCurrency?: string;
  singleCountry?: string;
  singleGameId?: string;
  singleOperatorId?: string;
  singleDevice?: string;
  /** Stakes that GAME RULES must show, such as "0.10". */
  singleMinStake?: string;
  singleMaxStake?: string;
  singleDefaultStake?: string;
  /** Full game URLs, used instead of the launch pages. They hold a session, so they stay here. */
  multiGameUrl?: string;
  singleGameUrl?: string;
  browsers?: number;
  /** Tests that run together as tabs of one browser. */
  tabs?: number;
  retries?: number;
  /** Shows the browser while the tests run. */
  headed?: boolean;
}

export type SettingName = keyof Settings;
export type SettingLimits = Pick<
  Project,
  'environments' | 'languages' | 'approvedOrigins' | 'maxBrowsers' | 'maxTabs' | 'gameDomains'
>;

/** The environment variables that the scripts already read. */
export const variables = {
  environment: 'TEST_ENV',
  languages: 'LANGUAGES',
  launcherUrl: 'LAUNCHER_URL',
  playerId: 'PLAYER_ID',
  currency: 'PLAYER_CURRENCY',
  jurisdiction: 'PLAYER_JURISDICTION',
  balanceSymbol: 'BALANCE_SYMBOL',
  appVersion: 'APP_VERSION',
  walletUrl: 'WALLET_URL',
  singlePlayerId: 'SINGLE_PLAYER_ID',
  singleCurrency: 'SINGLE_CURRENCY',
  singleCountry: 'SINGLE_COUNTRY',
  singleGameId: 'SINGLE_GAME_ID',
  singleOperatorId: 'SINGLE_OPERATOR_ID',
  singleDevice: 'SINGLE_DEVICE',
  singleMinStake: 'SINGLE_MIN_STAKE',
  singleMaxStake: 'SINGLE_MAX_STAKE',
  singleDefaultStake: 'SINGLE_DEFAULT_STAKE',
  multiGameUrl: 'MULTI_GAME_URL',
  singleGameUrl: 'SINGLE_GAME_URL',
} as const;

export const fullUrls = ['multiGameUrl', 'singleGameUrl'] as const;

/** Settings that are safe to share or keep with results. A full game URL holds a session. */
export function withoutFullUrls(settings: Settings): Settings {
  const { multiGameUrl: _multi, singleGameUrl: _single, ...rest } = settings;
  return rest;
}

/** Whether a full game URL is on a known domain. Its host may be new. */
export function isGameUrl(value: string, domains: string[]): boolean {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  return (
    !!url &&
    /^https?:$/.test(url.protocol) &&
    !url.username &&
    !url.password &&
    domains.some((domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`))
  );
}

export const maxRetries = 2;

export function isApproved(value: string, approvedOrigins: string[]): boolean {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  return !!url && !url.username && !url.password && approvedOrigins.includes(url.origin);
}

/** Characters that a text setting may have. */
export const limitOf = (name: string) => (name.endsWith('GameUrl') ? 4_000 : 500);

export const languagesOf = ({ languages }: Settings): string[] =>
  languages ? languages.split(',') : [];

/** How many tests run at the same time. */
export const together = ({ browsers = 1, tabs = 1 }: Settings) => Math.max(browsers, tabs);

/** Returns the first problem and the field it belongs to. */
export function findProblem(
  limits: SettingLimits,
  value: unknown,
): { field?: SettingName; message: string } | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { message: 'The settings are damaged.' };
  }
  for (const [name, setting] of Object.entries(value)) {
    if (setting === undefined) continue;
    const isText = Object.hasOwn(variables, name);
    const isNumber = name === 'browsers' || name === 'tabs' || name === 'retries';
    if (name === 'headed' && typeof setting === 'boolean') continue;
    if (!isText && !isNumber) return { message: `The setting "${name}" is not known.` };
    const valid = isText
      ? typeof setting === 'string' && setting.length <= limitOf(name) && !/\p{Cc}/u.test(setting)
      : typeof setting === 'number';
    if (!valid) return { field: name as SettingName, message: 'This value cannot be used.' };
  }

  const settings = value as Settings;
  const { environment, browsers = 1, tabs = 1, retries = 0 } = settings;
  if (environment && !limits.environments.includes(environment)) {
    return {
      field: 'environment',
      message: 'This environment is not in the scripts. Choose another one.',
    };
  }
  const languages = languagesOf(settings);
  const unknown = languages.filter((code) => !limits.languages.some((item) => item.code === code));
  if (unknown.length || new Set(languages).size !== languages.length) {
    return {
      field: 'languages',
      message: `Choose the languages again. Not in the scripts: ${unknown.join(', ') || 'none'}.`,
    };
  }
  if (languages.length && fullUrls.some((name) => settings[name])) {
    return {
      field: 'languages',
      message: 'A full game URL has its own language. Clear the languages or the URL.',
    };
  }
  for (const [field, name] of [
    ['launcherUrl', 'launcher'],
    ['walletUrl', 'wallet'],
  ] as const) {
    const url = settings[field];
    if (url && !isApproved(url, limits.approvedOrigins)) {
      return { field, message: `The ${name} URL is not on an approved address.` };
    }
    // The part after ? can hold a launch token, which must not be saved or shared.
    if (url && /[?#]/.test(url)) {
      return { field, message: 'Remove the ? or # and everything after it.' };
    }
  }
  for (const field of fullUrls) {
    const url = settings[field];
    if (url && !isGameUrl(url, limits.gameDomains)) {
      return { field, message: `The game URL must be on ${limits.gameDomains.join(' or ')}.` };
    }
  }
  if ((settings.currency || settings.jurisdiction) && !settings.playerId) {
    return {
      field: 'playerId',
      message: 'Changing the currency or jurisdiction also needs a matching player ID.',
    };
  }
  if (settings.currency && !settings.balanceSymbol) {
    return {
      field: 'balanceSymbol',
      message: 'Changing the currency also needs a matching balance symbol.',
    };
  }
  for (const field of ['singleMinStake', 'singleMaxStake', 'singleDefaultStake'] as const) {
    const stake = settings[field];
    if (stake && !(/^\d{1,7}(\.\d{1,2})?$/.test(stake) && Number(stake) > 0)) {
      return { field, message: 'Enter an amount above 0, such as 0.10.' };
    }
  }
  if (!Number.isInteger(browsers) || browsers < 1 || browsers > limits.maxBrowsers) {
    return { field: 'browsers', message: `Browsers must be between 1 and ${limits.maxBrowsers}.` };
  }
  if (!Number.isInteger(tabs) || tabs < 1 || tabs > limits.maxTabs) {
    return { field: 'tabs', message: `Tabs must be between 1 and ${limits.maxTabs}.` };
  }
  if (tabs > 1 && browsers > 1) {
    return { field: 'tabs', message: 'Tabs share one browser. Set the browsers to 1.' };
  }
  if ((tabs > 1 || browsers > 1) && fullUrls.some((name) => settings[name])) {
    return {
      field: tabs > 1 ? 'tabs' : 'browsers',
      message: 'With a full game URL, tests must run one at a time. Choose 1.',
    };
  }
  if (!Number.isInteger(retries) || retries < 0 || retries > maxRetries) {
    return { field: 'retries', message: `Retries must be between 0 and ${maxRetries}.` };
  }
}
