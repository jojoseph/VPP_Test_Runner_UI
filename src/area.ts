/** Starts the name of every area with API tests, which are shown apart from the others. */
export const apiPrefix = 'API: ';

export const launchTypes = ['multi', 'single'] as const;
/** Multi Game Launch opens a lobby with games and sub games. Single has one game on each tile. */
export type LaunchType = (typeof launchTypes)[number];
export const launchNames: Record<LaunchType, string> = {
  multi: 'Multi Game',
  single: 'Single Game',
};

/** The folder of a test decides its launch type. The path starts inside the tests folder. */
export const launchOf = (file: string): LaunchType =>
  file.replaceAll('\\', '/').startsWith('single/') ? 'single' : 'multi';
