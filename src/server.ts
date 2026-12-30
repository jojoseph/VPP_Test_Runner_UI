import { randomBytes } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import fastifyStatic from '@fastify/static';
import fastify, { type FastifyInstance } from 'fastify';
import type { BrowserType } from '@playwright/test';
import type { Catalogue } from './catalogue.ts';
import { LiveCatalogue } from './live-catalogue.ts';
import { makePdf, summaryHtml, testCasesHtml } from './pdf.ts';
import { readPipelineResult, saveProfile } from './profiles.ts';
import type { Project } from './project.ts';
import { Reports } from './reports.ts';
import { ResultStore, type SavedResult } from './result-store.ts';
import { keyOf, noSuite } from './results.ts';
import { RunManager, type RunProgress } from './run-manager.ts';
import type { SavedValues } from './saved-values.ts';
import type { SettingLimits } from './settings-rules.ts';
import type { ScriptVersion } from './script-zip.ts';
import {
  changesFileType,
  planChanges,
  readChangesFile,
  refuseSecrets,
  type ChangesFile,
  type FileState,
} from './changes.ts';
import { suiteFileType, writeSuiteFile } from './suite-file.ts';
import { Updater, type ScriptInfo, type UpdateState } from './updater.ts';
import { checkSuite, readSuiteFile, SuiteStore, UserError, type SavedSuite } from './suites.ts';

/** Everything the screens show. */
export interface AppState {
  project: string;
  token: string;
  catalogue: Catalogue;
  catalogueError: string;
  /** The first test list is not ready yet. */
  loading: boolean;
  newIds: string[];
  suites: SavedSuite[];
  limits: SettingLimits;
  savedValues?: SavedValues;
  run?: RunProgress;
  runError?: { slot: string; message: string };
  /** Which results exist. The results themselves are read when they are shown. */
  results: { slot: string; startedAt: string }[];
  /** Seconds that each test took on this PC. */
  timings: Record<string, number>;
  scripts: ScriptInfo;
  update: UpdateState;
  /** When changes of a colleague were added, if they can be undone. */
  canUndo?: string;
  pipelineUrl: string;
}

export interface SavedProfile {
  name: string;
  /** Nothing was saved, because another profile has this name. */
  exists: boolean;
}

export interface ZipCheck {
  version: ScriptVersion;
  older: boolean;
}

/** What this PC can share. */
export interface MyChanges {
  files: { path: string; isNew: boolean; tests: string[] }[];
  deleted: string[];
}

/** What a colleague's changes would do here. */
export interface ChangesCheck {
  created: string;
  files: { path: string; state: FileState }[];
  suites: string[];
  suiteClashes: string[];
}

export interface ImportCheck {
  suites: { name: string; count: number }[];
  /** Tests that are not in the scripts on this PC. */
  missing: string[];
  clashes: string[];
}

export interface ServerOptions {
  project: Project;
  dataFolder: string;
  webFolder: string;
  port: number;
  list: (project: Project) => Promise<Catalogue>;
  readValues: () => Promise<SavedValues>;
  /** Makes the PDFs. */
  browser: () => BrowserType;
  /** Installs the packages of a new version. Tests replace it. */
  install?: (folder: string) => Promise<void>;
}

export async function startServer(options: ServerOptions): Promise<FastifyInstance> {
  const { project } = options;
  const app = fastify({ bodyLimit: 5 * 1024 * 1024, forceCloseConnections: true });
  const token = randomBytes(32).toString('hex');
  const listeners = new Set<ServerResponse>();
  const send = (data: unknown) =>
    listeners.forEach((listener) => listener.write(`data: ${JSON.stringify(data)}\n\n`));
  const announce = () => send({});

  const suites = new SuiteStore(project, options.dataFolder);
  let savedValues: SavedValues | undefined;
  const list = async () => {
    const [catalogue, values] = await Promise.all([options.list(project), options.readValues()]);
    savedValues = values;
    return catalogue;
  };
  const live = new LiveCatalogue(project, options.dataFolder, list, announce);
  const results = new ResultStore(options.dataFolder);
  const runs = new RunManager(
    project,
    options.dataFolder,
    results,
    () => send({ run: runs.progress }),
    announce,
  );
  const updater = new Updater({
    project,
    dataFolder: options.dataFolder,
    list: options.list,
    install: options.install,
    onChange: announce,
    pause: () => live.stop(),
    resume: () => live.start(),
  });
  runs.savedEnvironment = () => savedValues?.environment ?? project.defaultEnvironment;

  // Only this app's own page may use the service. The exact host blocks other sites
  // that point their name at this PC, and the token blocks requests sent by other pages.
  app.removeContentTypeParser('text/plain');
  app.addHook('onRequest', async (request, reply) => {
    const address = app.server.address();
    const host = `127.0.0.1:${typeof address === 'object' ? address?.port : ''}`;
    reply.headers({
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    const reads = request.method === 'GET' || request.method === 'HEAD';
    const trusted =
      request.headers.host === host &&
      (reads ||
        (request.headers.origin === `http://${host}` && request.headers['x-token'] === token));
    if (!trusted) return reply.code(403).send({ message: 'Reload the page and try again.' });
  });

  app.setErrorHandler((error: Error & { statusCode?: number }, _request, reply) => {
    if (error instanceof UserError) return reply.code(400).send({ message: error.message });
    if (error.statusCode === 413)
      return reply.code(413).send({ message: 'The file is too large.' });
    console.error(error);
    return reply.code(error.statusCode ?? 500).send({ message: 'Something went wrong.' });
  });

  app.get('/api/state', (_request, reply): AppState => {
    reply.header('Cache-Control', 'no-store');
    return {
      project: project.name,
      token,
      catalogue: live.current,
      catalogueError: live.error,
      loading: live.loading,
      newIds: live.newIds,
      suites: suites.all(),
      limits: {
        environments: project.environments,
        languages: project.languages,
        approvedOrigins: project.approvedOrigins,
        maxBrowsers: project.maxBrowsers,
        maxTabs: project.maxTabs,
        gameDomains: project.gameDomains,
      },
      savedValues,
      run: runs.progress,
      runError: runs.error,
      results: results.list(),
      timings: results.timings(),
      scripts: updater.info,
      update: updater.state,
      canUndo: updater.canUndo,
      pipelineUrl: project.pipelineUrl,
    };
  });

  app.get('/api/events', (request, reply) => {
    reply.hijack();
    reply.raw.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    reply.raw.write('\n');
    listeners.add(reply.raw);
    request.raw.on('close', () => listeners.delete(reply.raw));
  });

  app.post('/api/refresh', async () => {
    await live.refresh();
    return {};
  });

  app.post('/api/suites', (request) => {
    const suite = suites.add(request.body);
    announce();
    return suite;
  });
  app.put<{ Params: { id: string }; Body: object }>('/api/suites/:id', (request) => {
    const suite = suites.update(request.params.id, request.body);
    announce();
    return suite;
  });
  app.delete<{ Params: { id: string } }>('/api/suites/:id', (request) => {
    const { id } = request.params;
    if (runs.progress?.slot === id) {
      throw new UserError('This suite is running. Stop the run before deleting it.');
    }
    suites.remove(id);
    results.remove(id);
    announce();
    return {};
  });

  type ImportBody = { text?: unknown; clash?: unknown };
  app.post<{ Body: ImportBody }>('/api/suites/check', (request): ImportCheck => {
    const contents = readSuiteFile(project, String(request.body?.text));
    const known = new Set(live.current.tests.map((test) => test.id));
    const ids = new Set(contents.flatMap((suite) => suite.ids));
    return {
      suites: contents.map((suite) => ({ name: suite.name, count: suite.ids.length })),
      missing: [...ids].filter((id) => !known.has(id)),
      clashes: contents.map((suite) => suite.name).filter((name) => suites.named(name)),
    };
  });
  app.post<{ Body: ImportBody }>('/api/suites/import', (request) => {
    const contents = readSuiteFile(project, String(request.body?.text));
    suites.import(contents, request.body.clash === 'replace' ? 'replace' : 'both');
    announce();
    return {};
  });

  type RunBody = { ids?: unknown; settings?: unknown; suiteId?: unknown };
  app.post<{ Body: RunBody }>('/api/runs', (request) => {
    if (updater.state.step) throw new UserError('Wait until the scripts are updated.');
    const { suiteId } = request.body;
    const suite = suiteId ? suites.find(String(suiteId)) : undefined;
    const name = suite?.name ?? 'This run';
    const { ids, settings } = checkSuite(project, { ...request.body, name });
    runs.start(live.current, ids, settings, suite?.id);
    announce();
    return {};
  });
  app.post('/api/runs/stop', () => {
    runs.stop();
    return {};
  });

  /** Accepts only a saved suite or the place for runs without one, never a file path. */
  function readResult(slot: string): { name: string; result: SavedResult } {
    const name = slot === noSuite ? 'Run without a suite' : suites.find(slot).name;
    const result = results.get(slot);
    if (!result) throw new UserError('There are no results yet.');
    return { name, result };
  }
  app.get<{ Params: { slot: string } }>('/api/results/:slot', (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return readResult(request.params.slot).result;
  });
  app.get<{ Params: { slot: string; id: string } }>(
    '/api/results/:slot/tests/:id',
    (request, reply) => {
      const { slot, id } = request.params;
      const known = readResult(slot).result.tests.some((test) => keyOf(test) === id);
      const details = known && results.details(slot, id);
      if (!details) throw new UserError('This test has no saved details. Run it again.');
      return reply.header('Cache-Control', 'no-store').send(details);
    },
  );
  app.get<{ Params: { slot: string; id: string; index: string } }>(
    '/api/results/:slot/tests/:id/pictures/:index',
    (request, reply) => {
      const { slot, id, index } = request.params;
      const known = readResult(slot).result.tests.some((test) => keyOf(test) === id);
      const image = known && results.picture(slot, id, Number(index));
      if (!image) throw new UserError('This picture was not saved. Run the test again.');
      return reply.header('Cache-Control', 'no-store').type('image/png').send(image);
    },
  );
  app.post<{ Params: { slot: string; kind: string } }>(
    '/api/results/:slot/pdf/:kind',
    async (request, reply) => {
      const { slot, kind } = request.params;
      const { name, result } = readResult(slot);
      const full = kind === 'full' && {
        read: (key: string) => results.details(slot, key),
        picture: (key: string, index: number) => results.picture(slot, key, index),
        about: savedValues?.modules ?? {},
      };
      const pdf = await makePdf(
        options.browser(),
        summaryHtml(project.name, name, result, project.languages, full || undefined),
      );
      return reply.type('application/pdf').send(pdf);
    },
  );
  app.post<{ Body: { ids?: unknown; name?: unknown } }>(
    '/api/tests/pdf',
    async (request, reply) => {
      const { name, ids } = checkSuite(project, request.body);
      const wanted = new Set(ids);
      const tests = live.current.tests.filter((test) => wanted.has(test.id));
      const pdf = await makePdf(options.browser(), testCasesHtml(project.name, name, tests));
      return reply.type('application/pdf').send(pdf);
    },
  );

  const requireNoRun = () => {
    if (runs.progress) throw new UserError('Wait for the test run to finish, or stop it.');
  };
  const reports = new Reports(project.folder, results.reportsFolder);
  app.addHook('onClose', () => reports.close());
  app.post<{ Params: { slot: string; name: string } }>(
    '/api/reports/:slot/:name',
    async (request) => {
      requireNoRun();
      const { slot, name } = request.params;
      readResult(slot);
      return { url: await reports.open(slot, name) };
    },
  );
  app.addContentTypeParser('application/zip', { parseAs: 'buffer' }, (_request, body, done) =>
    done(null, body),
  );
  const zipUpload = { bodyLimit: 50 * 1024 * 1024 };
  const readZip = (body: unknown) => {
    if (!Buffer.isBuffer(body)) throw new UserError('Choose a file.');
    return body;
  };
  type ProfileBody = { suiteId?: unknown; replace?: unknown };
  app.post<{ Body: ProfileBody }>('/api/profiles', (request): SavedProfile => {
    const { suiteId, replace } = request.body;
    return saveProfile(project, suites.find(String(suiteId)), replace === true);
  });
  app.post('/api/results/import', { bodyLimit: 20 * 1024 * 1024 }, async (request) => {
    const file = readZip(request.body);
    const tests = live.current.tests;
    const { suite, result } = await readPipelineResult(file, suites.all(), tests);
    const slot = suite?.id ?? noSuite;
    if (runs.progress?.slot === slot) throw new UserError('Wait for the test run to finish.');
    results.put(slot, result);
    announce();
    return { slot };
  });
  app.post('/api/scripts/get-latest', () => {
    requireNoRun();
    updater.updateFromGit();
    return {};
  });
  app.post('/api/scripts/create-zip', async (_request, reply) => {
    const { name, content } = await updater.createZip();
    return reply.type('application/zip').header('X-File-Name', name).send(content);
  });
  app.post('/api/scripts/check-zip', zipUpload, (request): Promise<ZipCheck> =>
    updater.checkZip(readZip(request.body)),
  );
  app.post('/api/scripts/install-zip', zipUpload, async (request) => {
    requireNoRun();
    await updater.updateFromZip(readZip(request.body));
    return {};
  });

  app.post('/api/changes/list', async (): Promise<MyChanges> => {
    const { files, deleted } = await updater.readChanges();
    const { tests } = live.current;
    return {
      files: files.map((file) => ({
        path: file.path,
        isNew: file.base === undefined,
        tests: tests.filter((test) => file.path.endsWith(`/${test.file}`)).map((test) => test.id),
      })),
      deleted,
    };
  });
  type ShareBody = { paths?: unknown; suiteIds?: unknown };
  app.post<{ Body: ShareBody }>('/api/changes/create', async (request): Promise<ChangesFile> => {
    const list = (value: unknown) => new Set(Array.isArray(value) ? value.map(String) : []);
    const [paths, suiteIds] = [list(request.body?.paths), list(request.body?.suiteIds)];
    const files = (await updater.readChanges()).files.filter((file) => paths.has(file.path));
    const chosen = suites.all().filter((suite) => suiteIds.has(suite.id));
    if (!files.length && !chosen.length) throw new UserError('Tick at least one file or suite.');
    refuseSecrets(files);
    return {
      type: changesFileType,
      version: 1,
      project: updater.projectId(),
      created: new Date().toISOString(),
      files,
      suites: JSON.parse(writeSuiteFile(chosen)).suites,
    };
  });
  type AddBody = { text?: unknown; clash?: unknown; suiteClash?: unknown };
  const largeText = { bodyLimit: 50 * 1024 * 1024 };
  const readShared = (body?: AddBody) =>
    readChangesFile(project, updater.projectId(), String(body?.text));
  app.post<{ Body: AddBody }>(
    '/api/changes/check',
    largeText,
    async (request): Promise<ChangesCheck> => {
      const changes = readShared(request.body);
      const plan = await planChanges(project.folder, changes.files);
      const names = changes.suites.map((suite) => String(suite?.name));
      return {
        created: changes.created,
        files: plan.map(({ path, state }) => ({ path, state })),
        suites: names,
        suiteClashes: names.filter((name) => suites.named(name)),
      };
    },
  );
  app.post<{ Body: AddBody }>('/api/changes/add', largeText, (request) => {
    requireNoRun();
    const changes = readShared(request.body);
    const { clash, suiteClash } = request.body;
    // The suites are read last, because they can use languages that come with the files.
    const addSuites = () => {
      if (!changes.suites.length) return '';
      try {
        const file = { type: suiteFileType, version: 1, suites: changes.suites };
        const contents = readSuiteFile(project, JSON.stringify(file));
        suites.import(contents, suiteClash === 'replace' ? 'replace' : 'both');
        return `Added suites: ${contents.map((suite) => suite.name).join(', ')}.`;
      } catch (error) {
        return `The suites were not added. ${(error as Error).message}`;
      }
    };
    updater.addChanges(changes, clash === 'theirs' ? 'theirs' : 'mine', addSuites);
    return {};
  });
  app.post('/api/changes/undo', () => {
    requireNoRun();
    updater.undoChanges();
    return {};
  });

  await app.register(fastifyStatic, { root: options.webFolder });
  app.addHook('onClose', async () => {
    live.stop();
    await runs.close();
    await updater.close();
    live.stop();
    for (const listener of listeners) listener.end();
  });

  await updater.readInfo();
  await app.listen({ host: '127.0.0.1', port: options.port });
  // The page opens at once and fills in when the first list is ready.
  live.start().catch((error: Error) => {
    live.error = error.message;
    live.loading = false;
    announce();
  });
  return app;
}
