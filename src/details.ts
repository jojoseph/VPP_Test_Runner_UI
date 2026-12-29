// What was tested. The scripts attach it to tests, and it also arrives in files from GitHub Actions.
import { redact } from './redact.ts';

const appFields = [
  'version',
  'launcher',
  'server',
  'browser',
  'screen',
  'system',
  'node',
  'player',
  'currency',
  'jurisdiction',
] as const;

export type AppDetails = Partial<Record<(typeof appFields)[number], string>>;

export const gameStates = ['running', 'down', 'blocked', 'missing'] as const;
export type GameState = (typeof gameStates)[number];

export interface GameStatus {
  id: string;
  game: string;
  subGame: string;
  needed: boolean;
  state: GameState;
}

/** A bet that a test tried to place. */
export interface BetResult {
  game: string;
  subGame: string;
  placed: boolean;
  stakes: number[];
  note: string;
}

/** Counts of API calls in one test. The calls themselves are read when they are shown. */
export interface CallCount {
  total: number;
  problems: number;
}

export interface NetworkCall {
  kind: string;
  method: string;
  url: string;
  params: Record<string, string>;
  request?: string;
  status?: number;
  response?: string;
  ms?: number;
  at: number;
  problems: string[];
}

export interface TestDetails {
  steps: { title: string; seconds: number; failed: boolean }[];
  notes: string[];
  calls: NetworkCall[];
  console: string[];
  leftOut: number;
}

export function cleanBets(value: unknown): BetResult[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.slice(0, 500).flatMap((item): BetResult[] => {
    const { game, subGame, placed, stakes, note } = Object(item) as Record<string, unknown>;
    if (!isText(game) || !isText(subGame) || !Array.isArray(stakes)) return [];
    const text = typeof note === 'string' ? redact(note).slice(0, 300) : '';
    return [{ game, subGame, placed: placed === true, stakes: stakes.map(Number), note: text }];
  });
}

const isText = (value: unknown, limit = 300): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= limit;

/** Keeps only known fields with short text. */
export function cleanApp(value: unknown): AppDetails | undefined {
  const source = Object(value) as Record<string, unknown>;
  const found = appFields.flatMap((name) => {
    const text = source[name];
    return isText(text) ? [[name, redact(text)]] : [];
  });
  return found.length ? Object.fromEntries(found) : undefined;
}

export function cleanGames(value: unknown): GameStatus[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const games = value.slice(0, 500).flatMap((item): GameStatus[] => {
    const { id, game, subGame, needed, state } = Object(item) as Record<string, unknown>;
    const valid = isText(id) && isText(game) && isText(subGame) && typeof needed === 'boolean';
    if (!valid || !gameStates.includes(state as GameState)) return [];
    return [{ id, game, subGame, needed, state: state as GameState }];
  });
  return games.length ? games : undefined;
}

/** The version to show, and a note when the entered one is not the one that was found. */
export function versionOf(entered?: string, found?: string): { text: string; note?: string } {
  if (!entered) return { text: found ?? 'Not known', note: found && 'Reported by the application' };
  if (!found) return { text: entered, note: 'Entered in Settings' };
  if (found.includes(entered)) return { text: found, note: 'Matches the version in Settings' };
  return { text: found, note: `Differs from ${entered}, entered in Settings` };
}
