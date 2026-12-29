import { existsSync, mkdirSync, readFileSync, watch, writeFileSync, type FSWatcher } from 'node:fs';
import path from 'node:path';
import type { Catalogue } from './catalogue.ts';
import type { Project } from './project.ts';

const week = 7 * 24 * 60 * 60 * 1000;

/** Keeps the test list up to date while the app is open. */
export class LiveCatalogue {
  current: Catalogue = { tests: [], problems: [] };
  /** Why the latest refresh failed. The last good list is kept. */
  error = '';
  newIds: string[] = [];
  loading = true;

  private readonly project: Project;
  private readonly list: () => Promise<Catalogue>;
  private readonly onChange: () => void;
  private readonly seenFile: string;
  private watchers: FSWatcher[] = [];
  private timer?: NodeJS.Timeout;
  private refreshing?: Promise<void>;
  private again = false;

  constructor(
    project: Project,
    dataFolder: string,
    list: () => Promise<Catalogue>,
    onChange: () => void,
  ) {
    this.project = project;
    this.list = list;
    this.onChange = onChange;
    this.seenFile = path.join(dataFolder, 'seen-tests.json');
    mkdirSync(dataFolder, { recursive: true });
  }

  async start(): Promise<void> {
    for (const folder of this.project.watch) {
      const watcher = watch(path.join(this.project.folder, folder), { recursive: true }, () => {
        // Saving or updating many files causes many events, so wait for a quiet moment.
        clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.refresh(), 500);
      });
      watcher.on('error', () => {
        this.error = 'New tests are no longer noticed. Restart the app.';
        this.onChange();
      });
      this.watchers.push(watcher);
    }
    await this.refresh();
  }

  stop(): void {
    clearTimeout(this.timer);
    for (const watcher of this.watchers) watcher.close();
    this.watchers = [];
  }

  /** Changes during a refresh cause one more refresh afterwards. */
  refresh(): Promise<void> {
    if (this.refreshing) {
      this.again = true;
      return this.refreshing;
    }
    this.refreshing = (async () => {
      do {
        this.again = false;
        try {
          this.current = await this.list();
          this.error = '';
          this.newIds = this.findNew();
        } catch (error) {
          this.error = (error as Error).message;
        }
      } while (this.again);
      this.refreshing = undefined;
      this.loading = false;
      this.onChange();
    })();
    return this.refreshing;
  }

  /** A test is new for a week. The first list ever read is not new. */
  private findNew(): string[] {
    const first = !existsSync(this.seenFile);
    const seen: Record<string, number> = first
      ? {}
      : JSON.parse(readFileSync(this.seenFile, 'utf8'));
    let changed = first;
    for (const { id } of this.current.tests) {
      if (id in seen) continue;
      seen[id] = first ? 0 : Date.now();
      changed = true;
    }
    if (changed) writeFileSync(this.seenFile, JSON.stringify(seen));
    return this.current.tests.map((t) => t.id).filter((id) => Date.now() - seen[id] < week);
  }
}
