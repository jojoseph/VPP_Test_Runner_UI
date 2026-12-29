import { useRef } from 'react';
import type { ImportCheck } from '../src/server.ts';
import type { Settings } from '../src/settings.ts';
import { writeSuiteFile, type SuiteContent } from '../src/suite-file.ts';
import type { SavedSuite } from '../src/suites.ts';
import { post, put, remove } from './api.ts';
import type { Question } from './Dialog.tsx';
import { plural, someOf } from './text.ts';

const settingNames: Record<keyof Settings, string> = {
  environment: 'Environment',
  launcherUrl: 'Launcher URL',
  playerId: 'Player ID',
  currency: 'Currency',
  jurisdiction: 'Jurisdiction',
  balanceSymbol: 'Balance symbol',
  browsers: 'Browsers',
  retries: 'Retries',
};

const describe = (settings: Settings) =>
  Object.entries(settings)
    .map(([name, value]) => `${settingNames[name as keyof Settings]}: ${value}`)
    .join(', ') || 'Uses the saved settings';

function download(suites: SuiteContent[]) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([writeSuiteFile(suites)], { type: 'application/json' }));
  const name = suites.length === 1 ? suites[0].name : 'all-suites';
  link.download = `${name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'suite'}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

interface Props {
  suites: SavedSuite[];
  known: ReadonlySet<string>;
  /** There is no test list to compare with yet. */
  loading: boolean;
  ask: (question: Question) => void;
  tell: (message: string) => void;
  onOpen: (suite: SavedSuite) => void;
  onNew: () => void;
  reload: () => Promise<void>;
}

export function SuitesPage({ suites, known, loading, ask, tell, onOpen, onNew, reload }: Props) {
  const picker = useRef<HTMLInputElement>(null);

  function rename(suite: SavedSuite) {
    ask({
      title: `Rename ${suite.name}`,
      ok: 'Rename',
      name: suite.name,
      onOk: async (name) => {
        await put(`suites/${suite.id}`, { name });
        await reload();
      },
    });
  }

  function copy({ name, ids, settings }: SavedSuite) {
    ask({
      title: `Copy ${name}`,
      ok: 'Copy',
      name: `${name.slice(0, 55)} copy`,
      onOk: async (newName) => {
        await post('suites', { name: newName, ids, settings });
        await reload();
      },
    });
  }

  function askDelete(suite: SavedSuite) {
    ask({
      title: `Delete ${suite.name}?`,
      body: <p>The test cases are not deleted.</p>,
      ok: 'Delete suite',
      onOk: async () => {
        await remove(`suites/${suite.id}`);
        await reload();
        tell(`Deleted ${suite.name}`);
      },
    });
  }

  async function importFile(file: File) {
    try {
      const text = await file.text();
      const check = await post<ImportCheck>('suites/check', { text });
      ask({
        title: 'Import suites',
        body: (
          <>
            <ul>
              {check.suites.slice(0, 8).map((suite) => (
                <li key={suite.name}>
                  {suite.name}, {plural(suite.count)}
                </li>
              ))}
              {check.suites.length > 8 && <li>{check.suites.length - 8} more</li>}
            </ul>
            {check.missing.length > 0 && (
              <p className="err">
                Not in the scripts on this PC: {someOf(check.missing)}. You may need to update the
                scripts.
              </p>
            )}
            {check.clashes.length > 0 && <p>You already have: {someOf(check.clashes)}.</p>}
          </>
        ),
        choices: check.clashes.length
          ? [
              { value: 'both', label: 'Keep both' },
              { value: 'replace', label: 'Replace mine' },
            ]
          : undefined,
        ok: 'Import',
        onOk: async (clash) => {
          await post('suites/import', { text, clash });
          await reload();
          tell('Suites imported');
        },
      });
    } catch (error) {
      tell(`${(error as Error).message} Nothing was imported.`);
    }
  }

  return (
    <section id="suites">
      <div className="row">
        <div>
          <h2>My suites</h2>
          <p className="muted">Each suite keeps its own tests and settings.</p>
        </div>
        <span className="push" />
        <button onClick={() => picker.current!.click()}>Import</button>
        <button disabled={!suites.length} onClick={() => download(suites)}>
          Export all
        </button>
        <button className="main" onClick={onNew}>
          New suite
        </button>
        <input
          ref={picker}
          type="file"
          accept=".json"
          hidden
          onChange={(event) => {
            const [file] = event.target.files!;
            if (file) void importFile(file);
            event.target.value = '';
          }}
        />
      </div>
      {!suites.length && (
        <p className="empty">No suites yet. Choose New suite, or import a file from a colleague.</p>
      )}
      {suites.map((suite) => {
        const missing = loading ? 0 : suite.ids.filter((id) => !known.has(id)).length;
        return (
          <article key={suite.id} aria-label={suite.name}>
            <div>
              <h3>{suite.name}</h3>
              <p>
                {plural(suite.ids.length)}. {describe(suite.settings)}
              </p>
              {missing > 0 && (
                <p className="err">{plural(missing)} not in the scripts on this PC</p>
              )}
            </div>
            <div className="row">
              <button className="main" disabled={loading} onClick={() => onOpen(suite)}>
                Open
              </button>
              <button onClick={() => rename(suite)}>Rename</button>
              <button onClick={() => copy(suite)}>Copy</button>
              <button onClick={() => download([suite])}>Export</button>
              <button onClick={() => askDelete(suite)}>Delete</button>
            </div>
          </article>
        );
      })}
    </section>
  );
}
