import { appendFileSync } from 'node:fs';
import type { FullConfig, Reporter, Suite, TestCase, TestResult } from '@playwright/test/reporter';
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
    }
  | { type: 'error'; message: string };

const idOf = (test: TestCase) => test.title.split(':')[0];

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
    });
  }

  onError(error: { message?: string }): void {
    this.write({ type: 'error', message: redact(error.message ?? 'Unknown error') });
  }

  private write(event: RunEvent): void {
    const file = process.env.TEST_RUNNER_EVENTS;
    if (file) appendFileSync(file, JSON.stringify(event) + '\n');
  }
}
