// Serves the Playwright and Allure reports of each saved result. They run their own scripts, so
// they get their own address and cannot use this app's service.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { promisify } from 'node:util';
import fastifyStatic from '@fastify/static';
import fastify, { type FastifyInstance } from 'fastify';
import { UserError } from './suites.ts';

const titles: Record<string, string> = { html: 'Playwright', allure: 'Allure' };

export class Reports {
  private readonly projectFolder: string;
  private readonly folder: string;
  private server?: Promise<FastifyInstance>;

  /** The second folder holds one folder of reports for each result. */
  constructor(projectFolder: string, folder: string) {
    this.projectFolder = projectFolder;
    this.folder = folder;
  }

  /** Returns the address of a report. The Allure report is built when it is first opened. */
  async open(slot: string, name: string): Promise<string> {
    if (!Object.hasOwn(titles, name)) throw new UserError('This report is not known.');
    const page = path.join(this.folder, slot, name, 'index.html');
    if (name === 'allure' && !existsSync(page)) await this.buildAllure(slot);
    if (!existsSync(page)) {
      throw new UserError(
        `These results have no ${titles[name]} report. A run that was stopped or that came from GitHub Actions has none, and neither has a run from an older version of this app. Run the tests again.`,
      );
    }
    const app = await (this.server ??= this.start());
    return `http://127.0.0.1:${(app.server.address() as AddressInfo).port}/${slot}/${name}/index.html`;
  }

  async close(): Promise<void> {
    await (await this.server)?.close();
  }

  private async buildAllure(slot: string): Promise<void> {
    const results = path.join(this.folder, slot, 'allure-results');
    if (!existsSync(results) || !readdirSync(results).length) return;
    const cli = path.join(this.projectFolder, 'node_modules/allure/cli.js');
    const output = path.join(this.folder, slot, 'allure');
    try {
      const options = { cwd: this.projectFolder, windowsHide: true, timeout: 120_000 };
      await promisify(execFile)(
        process.execPath,
        [cli, 'generate', results, '--output', output, '--clean'],
        options,
      );
    } catch {
      throw new UserError('The Allure report could not be made.');
    }
    // The report has its own copy, and the traces in it are large.
    if (existsSync(path.join(output, 'index.html'))) {
      rmSync(results, { recursive: true, force: true, maxRetries: 3 });
    }
  }

  private async start(): Promise<FastifyInstance> {
    const app = fastify({ forceCloseConnections: true });
    app.addHook('onRequest', async (request, reply) => {
      const { port } = app.server.address() as AddressInfo;
      if (request.headers.host !== `127.0.0.1:${port}`) return reply.code(403).send();
    });
    mkdirSync(this.folder, { recursive: true });
    await app.register(fastifyStatic, {
      root: path.resolve(this.folder),
      decorateReply: false,
      cacheControl: false,
    });
    await app.listen({ host: '127.0.0.1', port: 0 });
    return app;
  }
}
