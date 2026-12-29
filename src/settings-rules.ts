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
  /** Only for the results. The version that is tested depends on the environment. */
  appVersion?: string;
  browsers?: number;
  retries?: number;
  /** Shows the browser while the tests run. */
  headed?: boolean;
}

export type SettingName = keyof Settings;
export type SettingLimits = Pick<Project, 'environments' | 'approvedOrigins' | 'maxBrowsers'>;

/** The environment variables that the scripts already read. */
export const variables = {
  environment: 'TEST_ENV',
  launcherUrl: 'LAUNCHER_URL',
  playerId: 'PLAYER_ID',
  currency: 'PLAYER_CURRENCY',
  jurisdiction: 'PLAYER_JURISDICTION',
  balanceSymbol: 'BALANCE_SYMBOL',
  appVersion: 'APP_VERSION',
} as const;

export const maxRetries = 2;

export function isApproved(value: string, approvedOrigins: string[]): boolean {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  return !!url && !url.username && !url.password && approvedOrigins.includes(url.origin);
}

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
    const isNumber = name === 'browsers' || name === 'retries';
    if (name === 'headed' && typeof setting === 'boolean') continue;
    if (!isText && !isNumber) return { message: `The setting "${name}" is not known.` };
    const valid = isText
      ? typeof setting === 'string' && setting.length <= 500 && !/\p{Cc}/u.test(setting)
      : typeof setting === 'number';
    if (!valid) return { field: name as SettingName, message: 'This value cannot be used.' };
  }

  const settings = value as Settings;
  const { environment, launcherUrl, browsers = 1, retries = 0 } = settings;
  if (environment && !limits.environments.includes(environment)) {
    return {
      field: 'environment',
      message: 'This environment is not in the scripts. Choose another one.',
    };
  }
  if (launcherUrl && !isApproved(launcherUrl, limits.approvedOrigins)) {
    return { field: 'launcherUrl', message: 'The launcher URL is not on an approved address.' };
  }
  // The part after ? can hold a launch token, which must not be saved or shared.
  if (launcherUrl && /[?#]/.test(launcherUrl)) {
    return { field: 'launcherUrl', message: 'Remove the ? or # and everything after it.' };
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
  if (!Number.isInteger(browsers) || browsers < 1 || browsers > limits.maxBrowsers) {
    return { field: 'browsers', message: `Browsers must be between 1 and ${limits.maxBrowsers}.` };
  }
  if (!Number.isInteger(retries) || retries < 0 || retries > maxRetries) {
    return { field: 'retries', message: `Retries must be between 0 and ${maxRetries}.` };
  }
}
