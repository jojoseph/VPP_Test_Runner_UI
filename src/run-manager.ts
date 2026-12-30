import type { Catalogue } from './catalogue.ts';
import type { Project } from './project.ts';
import { redact } from './redact.ts';
import type { RunEvent } from './reporter.ts';
import type { ResultStore } from './result-store.ts';
import { noSuite, summarise, type Status } from './results.ts';
import { runTests } from './runner.ts';
import { languagesOf, type Settings } from './settings-rules.ts';
import { UserError } from './suites.ts';

export interface RunProgress {
  /** Suite ID, or the place for runs without a suite. */
  slot: string;
  state: 'starting' | 'running' | 'stopping';
  total: number;
  done: number;
  counts: Record<Status, number>;
}

/** Starts, follows and stops the one run that is allowed at a time. */
export class RunManager {
  progress?: RunProgress;
  /** Why the latest run could not start. */
  error?: { slot: string; message: string };

  private readonly project: Project;
  private readonly dataFolder: string;
  private readonly results: ResultStore;
  private readonly onProgress: () => void;
  private readonly onEnd: () => void;
  private controller = new AbortController();
  private running?: Promise<void>;

  constructor(
    project: Project,
    dataFolder: string,
    results: ResultStore,
    onProgress: () => void,
    onEnd: () => void,
  ) {
    this.project = project;
    this.dataFolder = dataFolder;
    this.results = results;
    this.onProgress = onProgress;
    this.onEnd = onEnd;
  }

  /** Returns when the run has been accepted, not when it ends. */
  start(catalogue: Catalogue, ids: string[], settings: Settings, slot = noSuite): void {
    if (this.progress) throw new UserError('A test run is already in progress.');
    this.controller = new AbortController();
    this.error = undefined;
    const { counts, tests } = summarise(ids, [], languagesOf(settings));
    this.progress = { slot, state: 'starting', total: tests.length, done: 0, counts };
    this.running = this.run(catalogue, ids, settings, slot);
  }

  stop(): void {
    if (!this.progress) return;
    this.progress.state = 'stopping';
    this.onProgress();
    this.controller.abort();
  }

  /** Stops a run and waits until its browsers are closed. */
  async close(): Promise<void> {
    this.controller.abort();
    await this.running;
  }

  private async run(
    catalogue: Catalogue,
    ids: string[],
    settings: Settings,
    slot: string,
  ): Promise<void> {
    const progress = this.progress!;
    const events: RunEvent[] = [];
    try {
      const result = await runTests({
        project: this.project,
        catalogue,
        ids,
        settings,
        dataFolder: this.dataFolder,
        signal: this.controller.signal,
        onEvent: (event) => {
          // The old result goes away only when the new run has really begun.
          if (event.type === 'begin') this.results.remove(slot);
          if (progress.state === 'starting') progress.state = 'running';
          events.push(event);
          progress.counts = summarise(ids, events, languagesOf(settings)).counts;
          progress.done = progress.total - progress.counts['not run'];
          this.onProgress();
        },
      });
      const environment = settings.environment ?? this.savedEnvironment();
      this.results.save(slot, result, catalogue.tests, settings, environment);
    } catch (error) {
      this.error = { slot, message: redact((error as Error).message) };
    } finally {
      this.progress = undefined;
      this.onEnd();
    }
  }

  /** Set by the server from the values saved in the automation project. */
  savedEnvironment = () => this.project.defaultEnvironment;
}
