import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Project } from './project.ts';
import { buildEnv } from './settings.ts';

/** The values that a run uses for fields that the user leaves empty. */
export interface SavedValues {
  environment: string;
  launcherUrl: string;
  /** The launcher URL of each environment, for when the user chooses one. */
  launcherUrls: Record<string, string>;
  playerId: string;
  currency: string;
  jurisdiction: string;
  balanceSymbol: string;
}

/** Asks the automation project, so its values are never copied into this app. */
export async function readSavedValues(project: Project): Promise<SavedValues> {
  const script = path.join(import.meta.dirname, '..', 'projects', project.valuesScript);
  const { stdout } = await promisify(execFile)(process.execPath, [script, project.folder], {
    cwd: project.folder,
    env: buildEnv(project, {}),
    windowsHide: true,
  });
  return JSON.parse(stdout);
}
