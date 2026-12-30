import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Project } from './project.ts';

/** The values that a run uses for fields that the user leaves empty. */
export interface SavedValues {
  environment: string;
  launcherUrl: string;
  /** The launcher URL of each environment, for when the user chooses one. */
  launcherUrls: Record<string, string>;
  /** The same for Single Game Launch. */
  walletUrl?: string;
  walletUrls?: Record<string, string>;
  singlePlayerId?: string;
  singleCurrency?: string;
  singleCountry?: string;
  singleGameId?: string;
  singleOperatorId?: string;
  singleDevice?: string;
  singleMinStake?: string;
  singleMaxStake?: string;
  singleDefaultStake?: string;
  /** The languages that the scripts know. */
  languages?: { code: string; name: string }[];
  /** What each module, or area, checks. */
  modules?: Record<string, string>;
  playerId: string;
  currency: string;
  jurisdiction: string;
  balanceSymbol: string;
}

/**
 * Asks the automation project, so its values are never copied into this app.
 * Also updates the environments and approved addresses of the project. Call it before buildEnv.
 */
export async function readSavedValues(project: Project): Promise<SavedValues> {
  const script = path.join(import.meta.dirname, '..', 'projects', project.valuesScript);
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [script, project.folder, project.defaultEnvironment],
    { cwd: project.folder, windowsHide: true },
  );
  const values = JSON.parse(stdout) as SavedValues;
  if (!values.environment) {
    throw new Error(`The environment "${project.defaultEnvironment}" is not in the scripts.`);
  }
  const origins = [...Object.values(values.launcherUrls), ...Object.values(values.walletUrls ?? {})]
    .filter(Boolean)
    .map((url) => new URL(url).origin);
  project.environments = Object.keys(values.launcherUrls);
  project.languages = values.languages ?? [];
  project.approvedOrigins = [...new Set(origins)];
  return values;
}
