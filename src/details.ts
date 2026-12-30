// What was tested. The scripts attach it to tests, and it also arrives in files from GitHub Actions.
import { launchTypes, type LaunchType } from './area.ts';
import { redact } from './redact.ts';
import type { ShownStep } from './steps.ts';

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

export const videoKinds = ['Streaming', 'Canned Contents', 'Not found'] as const;
/** Streaming is live. Canned Contents are recordings with a fixed length. */
export type VideoKind = (typeof videoKinds)[number];

/** What was tested, for each launch type in the run. */
export type AppsByLaunch = Partial<Record<LaunchType, AppDetails>>;

export interface GameStatus {
  launch?: LaunchType;
  id: string;
  game: string;
  /** Empty when the game has no sub games. */
  subGame: string;
  needed: boolean;
  state: GameState;
  video?: VideoKind;
}

/** A bet that a test tried to place. */
export interface BetResult {
  launch?: LaunchType;
  language?: string;
  game: string;
  subGame: string;
  placed: boolean;
  stakes: number[];
  note: string;
}

export const moneyStates = ['Open', 'Won', 'Lost', 'Returned', 'Not accepted'] as const;

/** The money of one bet, from the slip to History. */
export interface MoneyRow {
  /** The test that placed the bet. */
  id: string;
  language?: string;
  game: string;
  event: string;
  market: string;
  selection: string;
  price: string;
  symbol: string;
  stake: number;
  /** Stake x price. */
  payout?: number;
  /** The payout on the slip, if the test read it. */
  shown?: number;
  before?: number;
  afterBet?: number;
  state: (typeof moneyStates)[number];
  paid?: number;
  afterResult?: number;
  history?: 'Right' | 'Wrong';
  problems: string[];
}

/** Counts of API calls in one test. The calls themselves are read when they are shown. */
export interface CallCount {
  total: number;
  problems: number;
}

export interface NetworkCall {
  kind: string;
  /** What the call is for, if the scripts know it. */
  name?: string;
  about?: string;
  method: string;
  url: string;
  params: Record<string, string>;
  request?: string;
  status?: number;
  statusText?: string;
  response?: string;
  requestHeaders?: Record<string, string>;
  responseHeaders?: Record<string, string>;
  ms?: number;
  timing?: { connect: number; wait: number; download: number };
  size?: number;
  at: number;
  problems: string[];
}

/** A picture of the place of an error. The scripts attach it with this start of its name. */
export const pictureName = 'problem: ';

export interface TestDetails {
  steps: ShownStep[];
  notes: string[];
  calls: NetworkCall[];
  console: string[];
  /** Addresses that were opened. The last one is where the test ended. */
  pages?: string[];
  /** Captions of the pictures. The pictures are files next to the details. */
  pictures?: string[];
  leftOut: number;
}

export function cleanBets(value: unknown, launch?: LaunchType): BetResult[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.slice(0, 500).flatMap((item): BetResult[] => {
    const { game, subGame, placed, stakes, note } = Object(item) as Record<string, unknown>;
    if (!isText(game) || typeof subGame !== 'string' || !Array.isArray(stakes)) return [];
    const text = typeof note === 'string' ? redact(note).slice(0, 300) : '';
    const all = stakes.map(Number);
    return [{ launch, game, subGame, placed: placed === true, stakes: all, note: text }];
  });
}

export function cleanMoney(
  value: unknown,
  test: Pick<MoneyRow, 'id' | 'language'>,
): MoneyRow[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const rows = value.slice(0, 500).flatMap((item): MoneyRow[] => {
    const source = Object(item) as Record<string, unknown>;
    const text = (name: string) => (isText(source[name]) ? redact(source[name]) : '');
    const number = (name: string) =>
      Number.isFinite(source[name]) ? (source[name] as number) : undefined;
    const state = moneyStates.find((name) => name === source.state);
    const stake = number('stake');
    if (!state || stake === undefined) return [];
    const problems = Array.isArray(source.problems) ? source.problems : [];
    return [
      {
        id: test.id,
        language: test.language,
        game: text('game'),
        event: text('event'),
        market: text('market'),
        selection: text('selection'),
        price: text('price'),
        symbol: text('symbol'),
        stake,
        payout: number('payout'),
        shown: number('shown'),
        before: number('before'),
        afterBet: number('afterBet'),
        state,
        paid: number('paid'),
        afterResult: number('afterResult'),
        history: (['Right', 'Wrong'] as const).find((name) => name === source.history),
        problems: problems.slice(0, 10).flatMap((line) => (isText(line) ? [redact(line)] : [])),
      },
    ];
  });
  return rows.length ? rows : undefined;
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

/** The launch type comes from the file of the test, or from a pipeline summary. */
export function cleanGames(value: unknown, launch?: LaunchType): GameStatus[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const games = value.slice(0, 500).flatMap((item): GameStatus[] => {
    const source = Object(item) as Record<string, unknown>;
    const { id, game, subGame, needed, state } = source;
    const valid = isText(id) && isText(game) && typeof needed === 'boolean';
    if (!valid || typeof subGame !== 'string' || subGame.length > 300) return [];
    if (!gameStates.includes(state as GameState)) return [];
    const status: GameStatus = { id, game, subGame, needed, state: state as GameState };
    const type = launch ?? launchTypes.find((name) => name === source.launch);
    if (type) status.launch = type;
    const video = videoKinds.find((kind) => kind === source.video);
    if (video) status.video = video;
    return [status];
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
