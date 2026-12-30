import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import type { Project } from './project.ts';
import { findProblem, isApproved, together, variables, type Settings } from './settings-rules.ts';

/** Checks settings from a user or a file. Throws a message that can be shown to the user. */
export function checkSettings(project: Project, value: unknown): asserts value is Settings {
  const problem = findProblem(project, value);
  if (problem) throw new Error(problem.message);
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
  checkSettings(project, settings);

  const env = { ...shell };
  for (const [name, variable] of Object.entries(variables)) {
    const value = settings[name as keyof typeof variables];
    if (value) env[variable] = value;
  }
  // An old saved URL must not win over the environment that the user chose.
  // An empty value stops the .env file from setting it again.
  if (settings.environment && !settings.launcherUrl) env.LAUNCHER_URL = '';
  if (settings.environment && !settings.walletUrl) env.WALLET_URL = '';
  // A full game URL is only used when it was entered for this run.
  env.MULTI_GAME_URL = settings.multiGameUrl ?? '';
  env.SINGLE_GAME_URL = settings.singleGameUrl ?? '';
  // Without a choice, each game opens in its usual language.
  env.LANGUAGES = settings.languages ?? '';
  env.SHARED_BROWSER = (settings.tabs ?? 1) > 1 ? '1' : '';

  const file = path.join(project.folder, '.env');
  const saved = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
  // A saved environment may have been renamed or removed in the scripts since.
  if (!project.environments.includes(env.TEST_ENV ?? saved.TEST_ENV ?? '')) {
    env.TEST_ENV = project.defaultEnvironment;
  }
  for (const [name, title] of [
    ['LAUNCHER_URL', 'launcher'],
    ['WALLET_URL', 'wallet'],
  ]) {
    const url = env[name] ?? saved[name];
    if (url && !isApproved(url, project.approvedOrigins)) {
      throw new Error(`The saved ${title} URL is not on an approved address.`);
    }
  }
  return env;
}

export function runOptions(project: Project, settings: Settings): string[] {
  checkSettings(project, settings);
  const options = [`--workers=${together(settings)}`, `--retries=${settings.retries ?? 0}`];
  return settings.headed ? [...options, '--headed'] : options;
}
