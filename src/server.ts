import { randomBytes } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import fastifyStatic from '@fastify/static';
import fastify, { type FastifyInstance } from 'fastify';
import type { Catalogue } from './catalogue.ts';
import { LiveCatalogue } from './live-catalogue.ts';
import type { Project } from './project.ts';
import { readSuiteFile, SuiteStore, UserError, type SavedSuite } from './suites.ts';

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
  list: () => Promise<Catalogue>;
}

export async function startServer(options: ServerOptions): Promise<FastifyInstance> {
  const { project } = options;
  const app = fastify({ bodyLimit: 5 * 1024 * 1024, forceCloseConnections: true });
  const token = randomBytes(32).toString('hex');
  const listeners = new Set<ServerResponse>();
  const announce = () => listeners.forEach((listener) => listener.write('data: changed\n\n'));

  const suites = new SuiteStore(project, options.dataFolder);
  const live = new LiveCatalogue(project, options.dataFolder, options.list, announce);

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
    suites.remove(request.params.id);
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

  await app.register(fastifyStatic, { root: options.webFolder });
  app.addHook('onClose', async () => {
    live.stop();
    for (const listener of listeners) listener.end();
  });

  await app.listen({ host: '127.0.0.1', port: options.port });
  // The page opens at once and fills in when the first list is ready.
  live.start().catch((error: Error) => {
    live.error = error.message;
    live.loading = false;
    announce();
  });
  return app;
}
