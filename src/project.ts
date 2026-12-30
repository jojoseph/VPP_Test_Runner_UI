import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { recoverScripts } from './recover.ts';

export interface Project {
  name: string;
  /** Absolute path of the automation project. */
  folder: string;
  /** Test files that are not offered to users, by the start of their path. */
  exclude: string[];
  defaultEnvironment: string;
  /** Environments that the user can choose. Read from the scripts by readSavedValues. */
  environments: string[];
  /** Languages that the user can choose. Read together with them. */
  languages: { code: string; name: string }[];
  /** Script in the projects folder that prints the values saved in the automation project. */
  valuesScript: string;
  /** Scheme, host and port of every address that tests may use. Read together with them. */
  approvedOrigins: string[];
  maxBrowsers: number;
  /** Most tests that may run together as tabs of one browser. */
  maxTabs: number;
  /** A full game URL must be on one of these domains, or on a part of them. */
  gameDomains: string[];
  /** Page on GitHub where the pipeline is started. */
  pipelineUrl: string;
  /** Folders whose files QAs can share with each other. */
  share: string[];
  /** Folders to watch for new tests, inside the automation project. */
  watch: string[];
}

export function loadProject(file: string): Project {
  const project = JSON.parse(readFileSync(file, 'utf8')) as Project;
  const folder = path.resolve(path.dirname(file), project.folder);
  recoverScripts(folder);
  if (!existsSync(path.join(folder, 'package.json'))) {
    throw new Error(`The automation project was not found at ${folder}.`);
  }
  return { ...project, folder, environments: [], languages: [], approvedOrigins: [] };
}

/** Uses the automation project's own Playwright, so the versions always match. */
export function playwrightCli(project: Project): string {
  const require = createRequire(path.join(project.folder, 'package.json'));
  try {
    return path.join(path.dirname(require.resolve('@playwright/test/package.json')), 'cli.js');
  } catch {
    throw new Error(`Playwright is not installed in ${project.folder}. Run "npm ci" there.`);
  }
}
