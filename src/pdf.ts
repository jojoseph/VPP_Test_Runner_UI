import { versionOf } from './details.ts';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { BrowserType } from '@playwright/test';
import type { TestCase } from './catalogue.ts';
import type { Project } from './project.ts';
import type { SavedResult } from './result-store.ts';
import {
  dateTime,
  duration,
  failuresByArea,
  passRate,
  shortReason,
  statusOrder,
} from './summary.ts';

/** Uses the automation project's own browser, so nothing else has to be installed. */
export function projectBrowser(project: Project): BrowserType {
  // Follows the packages down to the browser library, without loading the test runner.
  let from = path.join(project.folder, 'package.json');
  // An update may have replaced the library since it was last used.
  const start = project.folder + path.sep;
  const { cache } = createRequire(from);
  for (const file of Object.keys(cache)) if (file.startsWith(start)) delete cache[file];

  for (const name of ['@playwright/test', 'playwright']) {
    from = createRequire(from).resolve(`${name}/package.json`);
  }
  return createRequire(from)('playwright-core').chromium;
}

const escapes: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
const safe = (text: string | number) => String(text).replace(/[&<>"']/g, (sign) => escapes[sign]);
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function table(headings: string[], rows: (string | number)[][]): string {
  const line = (tag: string, cells: (string | number)[]) =>
    `<tr>${cells.map((cell) => `<${tag}>${safe(cell)}</${tag}>`).join('')}</tr>`;
  return `<table><thead>${line('th', headings)}</thead><tbody>${rows
    .map((row) => line('td', row))
    .join('')}</tbody></table>`;
}

export function testCasesHtml(project: string, title: string, tests: TestCase[]): string {
  const areas = [...Map.groupBy(tests, (test) => test.area)];
  return document(
    `${project} test cases`,
    `${title}, ${tests.length} ${tests.length === 1 ? 'test' : 'tests'}, ${dateTime(new Date().toISOString())}`,
    areas
      .map(
        ([area, list]) =>
          `<h2>${safe(area)}</h2>` +
          table(
            ['Test', 'Title', 'Suites'],
            list.map((test) => [test.id, capital(test.title), test.suites.map(capital).join(', ')]),
          ),
      )
      .join(''),
  );
}

/** The error details stay in the app. This page may be sent to a client. */
export function summaryHtml(project: string, name: string, result: SavedResult): string {
  const { counts, tests } = result;
  const shown = statusOrder.filter((status) => counts[status]);
  const css = (status: string) => status.replace(' ', '-');
  const areas = failuresByArea(result);
  const failed = tests.filter((test) => test.status === 'failed');
  const version = versionOf(result.settings.appVersion, result.app?.version);
  // The player is left out, because it is a setting that a client does not need.
  const facts = [
    ['Environment', result.environment.toUpperCase()],
    ['Application version', version.note ? `${version.text} (${version.note})` : version.text],
    ['Game server', result.app?.server],
    ['Browser', result.app?.browser],
    ['Window size', result.app?.screen],
  ].flatMap(([name, value]) => (value ? [[name!, value]] : []));
  const notes = {
    finished: '',
    stopped: '<p class="note">This run was stopped before it finished.</p>',
    error: '<p class="note">This run ended with a problem, so it may not be complete.</p>',
  };
  return document(
    `${project} test summary`,
    [
      name,
      dateTime(result.startedAt),
      result.environment.toUpperCase(),
      duration(result.seconds),
    ].join(', '),
    `${notes[result.state]}
    <p class="rate"><b>${passRate(result)}</b> passed, not counting skipped or not run</p>
    <div class="split">${shown.map((s) => `<i class="${css(s)}" style="flex:${counts[s]}"></i>`).join('')}</div>
    <p class="keys">${shown.map((s) => `<span class="${css(s)}"><b>${counts[s]}</b> ${s}</span>`).join('')}</p>
    <h2>Environment and version</h2>${table(['Detail', 'Value'], facts)}
    ${
      result.games
        ? `<h2>Games and sub games</h2>${table(
            ['Game', 'Sub game', 'Needed', 'Status'],
            result.games.map((item) => [
              item.game,
              item.subGame,
              item.needed ? 'Yes' : 'No',
              capital(item.state),
            ]),
          )}`
        : ''
    }
    ${
      failed.length
        ? `<h2>Failures by area</h2>${areas
            .map(
              ([area, count]) =>
                `<div class="bar"><span>${safe(area)}</span><div><i style="width:${(count / areas[0][1]) * 100}%"></i></div><b>${count}</b></div>`,
            )
            .join('')}
          <h2>Failed tests</h2>${table(
            ['Test', 'Title', 'Reason'],
            failed.map((test) => [test.id, capital(test.title), shortReason(test.error)]),
          )}`
        : ''
    }
    <h2>All tests in this run</h2>${table(
      ['Test', 'Title', 'Result'],
      tests.map((test) => [test.id, capital(test.title), capital(test.status)]),
    )}`,
  );
}

function document(title: string, about: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${safe(title)}</title><style>
    body{margin:0;color:#14282a;font:12px/1.5 "Segoe UI",sans-serif;print-color-adjust:exact;-webkit-print-color-adjust:exact}
    h1{font-size:24px;line-height:1.2;margin:0}h2{font-size:15px;margin:24px 0 6px;break-after:avoid}p{margin:4px 0}
    .about{color:#54676a;border-bottom:2px solid #0c3b3e;padding-bottom:12px;margin-bottom:16px}
    table{width:100%;border-collapse:collapse}td,th{text-align:left;vertical-align:top;padding:5px 10px 5px 0;border-bottom:1px solid #dbe4e4;overflow-wrap:anywhere}
    th{color:#54676a}td:first-child{white-space:nowrap}td:last-child{min-width:90px}tr,.bar{break-inside:avoid}
    .rate b{font-size:40px;line-height:1.2;margin-right:8px}.note{background:#fff4d6;padding:8px 12px}
    .passed{--c:#00897b}.flaky{--c:#c98500}.failed{--c:#d03b3b}.skipped{--c:#8b989a}.not-run{--c:#c9d3d4}
    .split{display:flex;gap:2px;height:22px;margin:8px 0}.split i{background:var(--c);border-radius:4px;min-width:4px}
    .keys span{margin-right:24px}.keys span::before{content:"";display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;background:var(--c)}
    .bar{display:grid;grid-template-columns:170px 1fr 30px;gap:10px;align-items:center;padding:3px 0}.bar i{display:block;height:14px;background:#d03b3b;border-radius:0 4px 4px 0}
  </style></head><body><h1>${safe(title)}</h1><p class="about">${safe(about)}</p>${body}</body></html>`;
}

/** Makes the PDF without scripts or network access. */
export async function makePdf(browserType: BrowserType, html: string): Promise<Buffer> {
  const browser = await browserType.launch();
  try {
    const context = await browser.newContext({ javaScriptEnabled: false, offline: true });
    const page = await context.newPage();
    await page.setContent(html);
    return await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: { top: '14mm', bottom: '18mm', left: '14mm', right: '14mm' },
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate:
        '<div style="width:100%;font:9px sans-serif;color:#54676a;text-align:center">Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>',
    });
  } finally {
    await browser.close();
  }
}
