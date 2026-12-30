import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import type { FullConfig, Reporter, Suite, TestCase, TestResult } from '@playwright/test/reporter';
import path from 'node:path';
import { launchOf, type LaunchType } from './area.ts';
import {
  cleanApp,
  cleanBets,
  cleanGames,
  cleanMoney,
  pictureName,
  type AppDetails,
  type BetResult,
  type CallCount,
  type GameStatus,
  type MoneyRow,
  type TestDetails,
} from './details.ts';
import { redact } from './redact.ts';
import { keyOf, pictureFile } from './results.ts';
import { readSteps, type RawStep } from './steps.ts';

export type RunEvent =
  | { type: 'begin'; ids: string[]; browsers: number }
  | {
      type: 'test';
      id: string;
      launch?: LaunchType;
      /** Set when languages were chosen for the run. */
      language?: string;
      outcome: ReturnType<TestCase['outcome']>;
      interrupted: boolean;
      seconds: number;
      error?: string;
      app?: AppDetails;
      games?: GameStatus[];
      bets?: BetResult[];
      money?: MoneyRow[];
      calls?: CallCount;
    }
  | { type: 'error'; message: string };

const idOf = (test: TestCase) => test.title.split(':')[0];
/** Each chosen language is a Playwright project of its own. */
const languageOf = (test: TestCase) =>
  process.env.LANGUAGES ? test.parent.project()?.name : undefined;

function readAttachment(result: TestResult, name: string): unknown {
  const body = result.attachments.find((item) => item.name === name)?.body;
  try {
    return body && JSON.parse(body.toString('utf8'));
  } catch {
    return undefined;
  }
}

/** Pictures of the error, or the one that Playwright takes if the scripts made none. */
function readPictures({ attachments }: TestResult): { caption: string; image: Buffer }[] {
  const images = attachments.filter(({ contentType }) => contentType === 'image/png');
  const own = images.filter(({ name }) => name.startsWith(pictureName));
  const usual = images.filter(({ name }) => name === 'screenshot').slice(-1);
  return (own.length ? own : usual).slice(0, 5).flatMap(({ name, body, path: file }) => {
    try {
      const caption = name.startsWith(pictureName)
        ? redact(name.slice(pictureName.length))
        : 'The screen when the test stopped';
      return [{ caption, image: body ?? readFileSync(file!) }];
    } catch {
      return [];
    }
  });
}

/** Runs inside the automation project's Playwright, next to its own reporters. */
export default class ProgressReporter implements Reporter {
  private folder = '';

  printsToStdio(): boolean {
    return false;
  }

  onBegin(config: FullConfig, suite: Suite): void {
    this.folder = config.rootDir;
    this.write({ type: 'begin', ids: suite.allTests().map(idOf), browsers: config.workers });
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const launch = launchOf(path.relative(this.folder, test.location.file));
    const language = languageOf(test);
    this.write({
      type: 'test',
      id: idOf(test),
      launch,
      language,
      outcome: test.outcome(),
      interrupted: result.status === 'interrupted',
      seconds: result.duration / 1000,
      error: result.error?.message && redact(result.error.message),
      app: cleanApp(readAttachment(result, 'app-info')),
      games: cleanGames(readAttachment(result, 'game-status'), launch),
      bets: cleanBets(readAttachment(result, 'bets'), launch)?.map((bet) => ({ ...bet, language })),
      money: cleanMoney(readAttachment(result, 'bet-money'), { id: idOf(test), language }),
      calls: this.saveDetails(test, result),
    });
  }

  onError(error: { message?: string }): void {
    this.write({ type: 'error', message: redact(error.message ?? 'Unknown error') });
  }

  /** Written to its own file, because the calls of a long run are large. */
  private saveDetails(test: TestCase, result: TestResult): CallCount | undefined {
    const folder = process.env.TEST_RUNNER_DETAILS;
    if (!folder) return undefined;
    const log = readAttachment(result, 'network-log') as Partial<TestDetails> | undefined;
    const calls = log?.calls ?? [];
    const key = keyOf({ id: idOf(test), language: languageOf(test) });
    const pictures = result.status === test.expectedStatus ? [] : readPictures(result);
    for (const [index, { image }] of pictures.entries()) {
      writeFileSync(path.join(folder, pictureFile(key, index)), image);
    }
    const details: TestDetails = {
      steps: readSteps(result.steps as RawStep[]).map((step) => ({
        ...step,
        title: redact(step.title),
      })),
      notes: result.annotations.map(({ type, description }) => `${type}: ${description ?? ''}`),
      calls,
      console: log?.console ?? [],
      pages: log?.pages ?? [],
      pictures: pictures.map(({ caption }) => caption),
      leftOut: log?.leftOut ?? 0,
    };
    writeFileSync(path.join(folder, `${key}.json`), JSON.stringify(details));
    return { total: calls.length, problems: calls.filter((call) => call.problems.length).length };
  }

  private write(event: RunEvent): void {
    const file = process.env.TEST_RUNNER_EVENTS;
    if (file) appendFileSync(file, JSON.stringify(event) + '\n');
  }
}
