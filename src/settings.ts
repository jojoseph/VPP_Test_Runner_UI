import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import type { Project } from './project.ts';

/** What the user entered. Every field is optional. */
export interface Settings {
  environment?: string;
  launcherUrl?: string;
  playerId?: string;
  currency?: string;
  jurisdiction?: string;
  balanceSymbol?: string;
  browsers?: number;
  retries?: number;
}

const variables = {
  environment: 'TEST_ENV',
  launcherUrl: 'LAUNCHER_URL',
  playerId: 'PLAYER_ID',
  currency: 'PLAYER_CURRENCY',
  jurisdiction: 'PLAYER_JURISDICTION',
  balanceSymbol: 'BALANCE_SYMBOL',
} as const;

export function checkUrl(value: string, approvedOrigins: string[]): void {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (!url || url.username || url.password || !approvedOrigins.includes(url.origin)) {
    throw new Error('The launcher URL is not on an approved address.');
  }
}

/**
 * Builds the environment variables that the scripts already read.
 * Order: the user's settings, the shell, the project's .env file, then the project's defaults.
 */
export function buildEnv(
  project: Project,
  settings: Settings,
  shell: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  if ((settings.currency || settings.jurisdiction) && !settings.playerId) {
    throw new Error('Changing the currency or jurisdiction also needs a matching player ID.');
  }
  if (settings.currency && !settings.balanceSymbol) {
    throw new Error('Changing the currency also needs a matching balance symbol.');
  }

  const env = { ...shell };
  for (const [name, variable] of Object.entries(variables)) {
    const value = settings[name as keyof typeof variables];
    if (value) env[variable] = value;
  }
  // An old saved URL must not win over the environment that the user chose.
  // An empty value stops the .env file from setting it again.
  if (settings.environment && !settings.launcherUrl) env.LAUNCHER_URL = '';

  const file = path.join(project.folder, '.env');
  const saved = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
  if (!(env.TEST_ENV ?? saved.TEST_ENV)) env.TEST_ENV = project.defaultEnvironment;
  const url = env.LAUNCHER_URL ?? saved.LAUNCHER_URL;
  if (url) checkUrl(url, project.approvedOrigins);
  return env;
}

export function runOptions(project: Project, settings: Settings): string[] {
  const browsers = settings.browsers ?? 1;
  const retries = settings.retries ?? 0;
  if (!Number.isInteger(browsers) || browsers < 1 || browsers > project.maxBrowsers) {
    throw new Error(`Browsers must be between 1 and ${project.maxBrowsers}.`);
  }
  if (!Number.isInteger(retries) || retries < 0 || retries > 2) {
    throw new Error('Retries must be between 0 and 2.');
  }
  return [`--workers=${browsers}`, `--retries=${retries}`];
}
