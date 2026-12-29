import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SavedResult } from '../src/result-store.ts';
import type { AppState } from '../src/server.ts';
import { noSuite } from '../src/results.ts';
import { findProblem, type Settings } from '../src/settings-rules.ts';
import type { SavedSuite } from '../src/suites.ts';
import { duration, estimate } from '../src/summary.ts';
import { downloadPdf, loadState, post, put } from './api.ts';
import { Dialog, type Question } from './Dialog.tsx';
import { ScriptsPanel } from './ScriptsPanel.tsx';
import { PipelinePage } from './PipelinePage.tsx';
import { ResultsPage } from './ResultsPage.tsx';
import { sameIds, sameSettings, type Filter } from './selection.ts';
import { savedFor, SettingsPage } from './SettingsPage.tsx';
import { SuitesPage } from './SuitesPage.tsx';
import { TestsPage } from './TestsPage.tsx';
import { plural, someOf } from './text.ts';

interface Toast {
  message: string;
  undo?: () => void;
}

/** The unsaved work, kept in this browser so a restart does not lose it. */
interface Draft {
  ids: string[];
  suiteId: string;
  /** Used when no suite is open. */
  settings: Settings;
  /** Unsaved settings of the open suite. */
  suiteSettings?: Settings;
}

function readDraft(): Draft {
  try {
    const draft = JSON.parse(localStorage.getItem('draft') ?? '') as Draft;
    if (Array.isArray(draft.ids)) return { ...draft, settings: draft.settings ?? {} };
  } catch {
    // Nothing is saved yet, or it cannot be read.
  }
  return { ids: [], suiteId: '', settings: {} };
}

const startFilter: Filter = { suite: 'regression', words: '', area: '', only: '' };

export function App() {
  const [state, setState] = useState<AppState>();
  const [problem, setProblem] = useState('');
  const [page, setPage] = useState(location.hash);
  const [draft] = useState(readDraft);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(draft.ids));
  const [suiteId, setSuiteId] = useState(draft.suiteId);
  const [ownSettings, setOwnSettings] = useState(draft.settings);
  const [suiteSettings, setSuiteSettings] = useState(draft.suiteSettings);
  const [slot, setSlot] = useState('');
  const [filter, setFilter] = useState<Filter>(startFilter);
  const [question, setQuestion] = useState<Question>();
  const [toast, setToast] = useState<Toast>();

  const known = useMemo(
    () => new Set(state?.catalogue.tests.map((test) => test.id)),
    [state?.catalogue],
  );
  /** The selection without tests that are no longer in the scripts. */
  const chosen = useMemo(
    () => new Set([...selected].filter((id) => known.has(id))),
    [selected, known],
  );
  const suite = state?.suites.find((item) => item.id === suiteId);
  const settings = suite ? (suiteSettings ?? suite.settings) : ownSettings;
  const settingsChanged = !!suite && !sameSettings(settings, suite.settings);
  const testsChanged = useMemo(
    () =>
      !!suite &&
      !state!.loading &&
      !sameIds(
        chosen,
        suite.ids.filter((id) => known.has(id)),
      ),
    [suite, chosen, known, state],
  );
  const changed = testsChanged || settingsChanged;

  // Lets the loader below see the latest values without restarting.
  const latest = useRef({ state, selected, suiteId });
  latest.current = { state, selected, suiteId };

  const load = useCallback(async () => {
    try {
      const next = await loadState();
      const { state: old, selected: ids, suiteId: id } = latest.current;
      const before = old?.suites.find((item) => item.id === id);
      const after = next.suites.find((item) => item.id === id);
      // If the open suite was changed elsewhere and has no unsaved work here, follow it.
      if (before && after && !sameIds(before.ids, after.ids) && sameIds(ids, before.ids)) {
        setSelected(new Set(after.ids));
      }
      if (id && !after) setSuiteId('');
      setState(next);
      setProblem('');
    } catch (error) {
      setProblem((error as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
    const events = new EventSource('/api/events');
    events.onmessage = (event) => {
      const message = JSON.parse(event.data) as Pick<AppState, 'run'>;
      // Progress comes often, so it carries its own figures.
      if (message.run) setState((now) => now && { ...now, run: message.run });
      else void load();
    };
    events.onopen = () => void load();
    events.onerror = () => setProblem('The app is not running. Start it again to continue.');
    const onHash = () => setPage(location.hash);
    addEventListener('hashchange', onHash);
    return () => {
      events.close();
      removeEventListener('hashchange', onHash);
    };
  }, [load]);

  useEffect(() => {
    try {
      localStorage.setItem(
        'draft',
        JSON.stringify({
          ids: [...selected],
          suiteId,
          settings: ownSettings,
          suiteSettings,
        } satisfies Draft),
      );
    } catch {
      // The app still works without it.
    }
  }, [selected, suiteId, ownSettings, suiteSettings]);

  useEffect(() => {
    const timer = setTimeout(() => setToast(undefined), 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  function select(next: ReadonlySet<string>, many: boolean) {
    const before = selected;
    setSelected(next);
    if (!many) return setToast(undefined);
    const count = [...next].filter((id) => known.has(id)).length;
    setToast({ message: `${plural(count)} selected`, undo: () => setSelected(before) });
  }

  /** Runs the action now, or after the user agrees to lose unsaved changes. */
  function leaveSuite(action: () => void) {
    if (suite ? !changed : !chosen.size) return action();
    setQuestion({
      title: 'Leave without saving?',
      body: (
        <p>{suite ? `Your changes to ${suite.name}` : 'The tests you selected'} will be lost.</p>
      ),
      ok: 'Leave',
      // Waits until this dialog has closed, because the action may open another one.
      onOk: () => void setTimeout(action),
    });
  }

  function openSuite(target: SavedSuite) {
    const open = () => {
      setSelected(new Set(target.ids));
      setSuiteId(target.id);
      setSuiteSettings(undefined);
      setFilter({ ...startFilter, only: 'selected' });
      location.hash = 'tests';
    };
    leaveSuite(() => {
      const missing = target.ids.filter((id) => !known.has(id));
      if (!missing.length) return open();
      setQuestion({
        title: 'Some tests are missing',
        body: (
          <>
            <p>
              Not in the scripts on this PC: {someOf(missing)}. You may need to update the scripts.
            </p>
            <p>If you change and save this suite here, the missing tests are removed from it.</p>
          </>
        ),
        ok: 'Continue',
        onOk: open,
      });
    });
  }

  /** Starts from the current selection, unless it belongs to an open suite. */
  function newSuite() {
    if (suite) return closeSuite();
    setFilter(startFilter);
    location.hash = 'tests';
  }

  function closeSuite() {
    leaveSuite(() => {
      setSuiteId('');
      setSuiteSettings(undefined);
      setSelected(new Set());
      setFilter(startFilter);
      location.hash = 'tests';
    });
  }

  function saveAsNew() {
    setQuestion({
      title: 'Save as a new suite',
      ok: 'Save suite',
      name: '',
      onOk: async (name) => {
        const saved = await post<SavedSuite>('suites', { name, ids: [...chosen], settings });
        await load();
        setSuiteId(saved.id);
        setSuiteSettings(undefined);
        setToast({ message: `Saved ${saved.name}` });
      },
    });
  }

  async function saveChanges() {
    try {
      await put(`suites/${suite!.id}`, {
        // Tests that are missing on this PC stay in the suite unless its tests were changed.
        ids: testsChanged ? [...chosen] : suite!.ids,
        settings,
      });
      await load();
      setSuiteSettings(undefined);
      setToast({ message: `Saved ${suite!.name}` });
    } catch (error) {
      setToast({ message: (error as Error).message });
    }
  }

  function askToRun(ids: string[], using: Settings, target?: SavedSuite, unsaved = false) {
    const { limits, timings } = state!;
    const problem = findProblem(limits, using);
    if (problem) {
      setToast({ message: `Check the settings. ${problem.message}` });
      if (target?.id === suite?.id) location.hash = 'settings';
      return;
    }
    const present = ids.filter((id) => known.has(id));
    const missing = ids.filter((id) => !known.has(id));
    if (!present.length) {
      return setToast({ message: 'None of these tests are in the scripts on this PC.' });
    }
    const browsers = using.browsers ?? 1;
    const environment = using.environment ?? savedFor(state!, using).environment;
    let runSettings = using;
    /** For this run only. An entered URL belongs to the environment it was entered for. */
    const chooseEnvironment = (name: string) => {
      const { launcherUrl: _url, ...rest } = using;
      const { headed } = runSettings;
      runSettings = name === environment ? { ...using } : { ...rest, environment: name };
      runSettings.headed = headed;
    };
    setQuestion({
      title: `Run ${plural(present.length)}?`,
      body: (
        <>
          <label>
            Environment for this run
            <select
              defaultValue={environment}
              onChange={(event) => chooseEnvironment(event.target.value)}
            >
              {limits.environments.map((name) => (
                <option key={name} value={name}>
                  {name.toUpperCase()}
                </option>
              ))}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              defaultChecked={!!using.headed}
              onChange={(event) => {
                runSettings = { ...runSettings, headed: event.target.checked || undefined };
              }}
            />{' '}
            Show the browser while the tests run
          </label>
          {using.launcherUrl && (
            <p>
              Uses the launcher URL from the settings, unless you choose another environment here.
            </p>
          )}
          <p>
            With {browsers === 1 ? '1 browser' : `${browsers} browsers`}, this takes about{' '}
            {duration(estimate(present, timings, browsers))}.
          </p>
          <p>
            QA supports {limits.maxBrowsers} browsers in total, so check that no one else is running
            too many tests.
          </p>
          {unsaved && <p>Your unsaved changes to {target!.name} are used in this run.</p>}
          {missing.length > 0 && (
            <p className="err">Left out, not in the scripts on this PC: {someOf(missing)}.</p>
          )}
          <p>
            The previous results of {target ? target.name : 'runs without a suite'} are replaced.
          </p>
        </>
      ),
      ok: 'Run',
      onOk: async () => {
        await post('runs', { ids: present, settings: runSettings, suiteId: target?.id });
        await load();
        setSlot(target?.id ?? noSuite);
        location.hash = 'results';
      },
    });
  }

  function selectFailed(result: SavedResult) {
    const select = () => {
      const failed = result.tests.filter((test) => test.status === 'failed').map(({ id }) => id);
      setSuiteId('');
      setSuiteSettings(undefined);
      setSelected(new Set(failed));
      setOwnSettings(result.settings);
      setFilter({ ...startFilter, only: 'selected' });
      location.hash = 'tests';
      setToast({ message: `${plural(failed.length)} selected, with the settings of that run` });
    };
    // Nothing is lost when the selection is the one that was just run.
    const sameRun =
      sameIds(
        chosen,
        result.tests.map((test) => test.id),
      ) && !suite;
    if (sameRun) select();
    else leaveSuite(select);
  }

  async function savePdf(path: string, name: string, body?: object) {
    try {
      await downloadPdf(path, name, body);
    } catch (error) {
      setToast({ message: (error as Error).message });
    }
  }

  const pages = ['tests', 'suites', 'settings', 'pipeline', 'results'];
  const now = pages.includes(page.slice(1)) ? page.slice(1) : 'tests';
  // Shows the run in progress first, then the latest result, unless the user chose another.
  const slotExists = slot === noSuite || state?.suites.some((item) => item.id === slot);
  const shownSlot = slotExists ? slot : (state?.run?.slot ?? state?.results[0]?.slot ?? noSuite);
  return (
    <>
      <header>
        <h1>Test Runner</h1>
        <nav aria-label="Main">
          {[
            ['tests', 'Tests'],
            ['suites', 'My suites'],
            ['settings', 'Settings'],
            ['pipeline', 'CI/CD'],
            ['results', 'Results'],
          ].map(([id, name]) => (
            <a key={id} href={`#${id}`} aria-current={now === id ? 'page' : undefined}>
              {name}
            </a>
          ))}
        </nav>
        <small>{state?.project}</small>
      </header>
      {problem && (
        <p className="notice" role="alert">
          {problem}
        </p>
      )}
      <main>
        {!state ? (
          <p className="empty">Opening…</p>
        ) : now === 'settings' ? (
          <SettingsPage
            state={state}
            settings={settings}
            setSettings={suite ? setSuiteSettings : setOwnSettings}
            suiteName={suite?.name}
            changed={settingsChanged}
            onSave={() => void saveChanges()}
          >
            <ScriptsPanel
              state={state}
              ask={setQuestion}
              tell={(message) => setToast({ message })}
              reload={load}
            />
          </SettingsPage>
        ) : now === 'pipeline' ? (
          <PipelinePage
            state={state}
            ask={setQuestion}
            tell={(message) => setToast({ message })}
            onImported={async (imported) => {
              await load();
              setSlot(imported);
              location.hash = 'results';
            }}
          />
        ) : now === 'results' ? (
          <ResultsPage
            state={state}
            slot={shownSlot}
            setSlot={setSlot}
            tell={(message) => setToast({ message })}
            onSelectFailed={selectFailed}
            onPdf={savePdf}
          />
        ) : now === 'suites' ? (
          <SuitesPage
            suites={state.suites}
            known={known}
            loading={!known.size}
            ask={setQuestion}
            tell={(message) => setToast({ message })}
            running={!!state.run || !!state.update.step}
            onRun={(target) =>
              target.id === suite?.id
                ? askToRun(testsChanged ? [...chosen] : target.ids, settings, target, changed)
                : askToRun(target.ids, target.settings, target)
            }
            onOpen={openSuite}
            onNew={newSuite}
            reload={load}
          />
        ) : (
          <TestsPage
            state={state}
            selected={chosen}
            select={select}
            filter={filter}
            setFilter={setFilter}
            suite={suite}
            changed={changed}
            onSave={() => (suite ? void saveChanges() : saveAsNew())}
            running={!!state.run || !!state.update.step}
            onRun={() => askToRun([...chosen], settings, suite, changed)}
            onPdf={() =>
              void savePdf('tests/pdf', 'Test cases', {
                ids: [...chosen],
                name: suite?.name ?? 'Selected tests',
              })
            }
            onSaveNew={saveAsNew}
            onCloseSuite={closeSuite}
          />
        )}
      </main>
      {question && (
        <Dialog
          key={question.title}
          question={question}
          onClose={() => setQuestion((now) => (now === question ? undefined : now))}
        />
      )}
      {toast && (
        <div id="toast" role="status">
          {toast.message}
          {toast.undo && (
            <button
              onClick={() => {
                toast.undo!();
                setToast(undefined);
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </>
  );
}
