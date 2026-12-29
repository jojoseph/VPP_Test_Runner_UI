import { appendFileSync, writeFileSync } from 'node:fs';
import type { FullConfig, Reporter, Suite, TestCase, TestResult } from '@playwright/test/reporter';
import path from 'node:path';
import {
  cleanApp,
  cleanBets,
  cleanGames,
  type AppDetails,
  type BetResult,
  type CallCount,
  type GameStatus,
  type TestDetails,
} from './details.ts';
import { redact } from './redact.ts';

export type RunEvent =
  | { type: 'begin'; ids: string[]; browsers: number }
  | {
      type: 'test';
      id: string;
      outcome: ReturnType<TestCase['outcome']>;
      interrupted: boolean;
      seconds: number;
      error?: string;
      app?: AppDetails;
      games?: GameStatus[];
      bets?: BetResult[];
      calls?: CallCount;
    }
  | { type: 'error'; message: string };

const idOf = (test: TestCase) => test.title.split(':')[0];

function readAttachment(result: TestResult, name: string): unknown {
  const body = result.attachments.find((item) => item.name === name)?.body;
  try {
    return body && JSON.parse(body.toString('utf8'));
  } catch {
    return undefined;
  }
}

/** Runs inside the automation project's Playwright, next to its own reporters. */
export default class ProgressReporter implements Reporter {
  printsToStdio(): boolean {
    return false;
  }

  onBegin(config: FullConfig, suite: Suite): void {
    this.write({ type: 'begin', ids: suite.allTests().map(idOf), browsers: config.workers });
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    this.write({
      type: 'test',
      id: idOf(test),
      outcome: test.outcome(),
      interrupted: result.status === 'interrupted',
      seconds: result.duration / 1000,
      error: result.error?.message && redact(result.error.message),
      app: cleanApp(readAttachment(result, 'app-info')),
      games: cleanGames(readAttachment(result, 'game-status')),
      bets: cleanBets(readAttachment(result, 'bets')),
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
    const details: TestDetails = {
      steps: result.steps
        .filter((step) => step.category === 'test.step')
        .map((step) => ({
          title: step.title,
          seconds: step.duration / 1000,
          failed: !!step.error,
        })),
      notes: result.annotations.map(({ type, description }) => `${type}: ${description ?? ''}`),
      calls,
      console: log?.console ?? [],
      leftOut: log?.leftOut ?? 0,
    };
    writeFileSync(path.join(folder, `${idOf(test)}.json`), JSON.stringify(details));
    return { total: calls.length, problems: calls.filter((call) => call.problems.length).length };
  }

  private write(event: RunEvent): void {
    const file = process.env.TEST_RUNNER_EVENTS;
    if (file) appendFileSync(file, JSON.stringify(event) + '\n');
  }
}
