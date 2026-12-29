// Serves the reports of the latest run on this PC. They run their own scripts, so they get
// their own address and cannot use this app's service.
import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { promisify } from 'node:util';
import fastifyStatic from '@fastify/static';
import fastify, { type FastifyInstance } from 'fastify';
import { UserError } from './suites.ts';

export class Reports {
  private readonly folder: string;
  private server?: Promise<FastifyInstance>;

  constructor(projectFolder: string) {
    this.folder = projectFolder;
  }

  /** Returns the address of a report. The Allure report is built first. */
  async open(name: string): Promise<string> {
    if (name !== 'html' && name !== 'allure') throw new UserError('This report is not known.');
    if (name === 'allure') await this.buildAllure();
    if (!existsSync(path.join(this.folder, 'reports', name, 'index.html'))) {
      throw new UserError('There is no report yet. Run some tests on this PC first.');
    }
    const app = await (this.server ??= this.start());
    return `http://127.0.0.1:${(app.server.address() as AddressInfo).port}/${name}/index.html`;
  }

  async close(): Promise<void> {
    await (await this.server)?.close();
  }

  private async buildAllure(): Promise<void> {
    const results = path.join(this.folder, 'allure-results');
    if (!existsSync(results) || !readdirSync(results).length) return;
    const cli = path.join(this.folder, 'node_modules/allure/cli.js');
    const args = [cli, 'generate', './allure-results', '--output', 'reports/allure', '--clean'];
    try {
      const options = { cwd: this.folder, windowsHide: true, timeout: 120_000 };
      await promisify(execFile)(process.execPath, args, options);
    } catch {
      throw new UserError('The Allure report could not be made.');
    }
  }

  private async start(): Promise<FastifyInstance> {
    const app = fastify({ forceCloseConnections: true });
    app.addHook('onRequest', async (request, reply) => {
      const { port } = app.server.address() as AddressInfo;
      if (request.headers.host !== `127.0.0.1:${port}`) return reply.code(403).send();
    });
    for (const name of ['html', 'allure']) {
      await app.register(fastifyStatic, {
        root: path.join(this.folder, 'reports', name),
        prefix: `/${name}/`,
        decorateReply: false,
        cacheControl: false,
      });
    }
    await app.listen({ host: '127.0.0.1', port: 0 });
    return app;
  }
}
