// The file that QAs send to each other. Used by both the service and the screens.
import { withoutFullUrls, type Settings } from './settings-rules.ts';

export interface SuiteContent {
  name: string;
  ids: string[];
  settings: Settings;
}

export const suiteFileType = 'test-runner-suites';

export function writeSuiteFile(suites: SuiteContent[]): string {
  const content = suites.map(({ name, ids, settings }) => ({
    name,
    tests: { ids },
    settings: withoutFullUrls(settings),
  }));
  return JSON.stringify({ type: suiteFileType, version: 1, suites: content }, null, 2);
}
