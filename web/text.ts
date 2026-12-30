import { launchNames, launchTypes, type LaunchType } from '../src/area.ts';

export const plural = (count: number, word = 'test') =>
  `${count.toLocaleString('en-GB')} ${word}${count === 1 ? '' : 's'}`;

export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** For example "3 Multi Game, 2 Single Game". */
export function countLaunches(launches: LaunchType[]): string {
  return launchTypes
    .map((type) => [launches.filter((item) => item === type).length, launchNames[type]] as const)
    .filter(([count]) => count)
    .map(([count, name]) => `${count.toLocaleString('en-GB')} ${name}`)
    .join(', ');
}

/** The first few IDs, for a message. */
export const someOf = (ids: string[]) =>
  ids.slice(0, 5).join(', ') + (ids.length > 5 ? ` and ${ids.length - 5} more` : '');
