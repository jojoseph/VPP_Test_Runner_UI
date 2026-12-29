import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppState } from '../src/server.ts';
import type { SavedSuite } from '../src/suites.ts';
import { loadState, post, put } from './api.ts';
import { Dialog, type Question } from './Dialog.tsx';
import { sameIds, type Filter } from './selection.ts';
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
}

function readDraft(): Draft {
  try {
    const draft = JSON.parse(localStorage.getItem('draft') ?? '') as Draft;
    if (Array.isArray(draft.ids)) return draft;
  } catch {
    // Nothing is saved yet, or it cannot be read.
  }
  return { ids: [], suiteId: '' };
}

const startFilter: Filter = { suite: 'regression', words: '', area: '', only: '' };

export function App() {
  const [state, setState] = useState<AppState>();
  const [problem, setProblem] = useState('');
  const [page, setPage] = useState(location.hash);
  const [draft] = useState(readDraft);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(draft.ids));
  const [suiteId, setSuiteId] = useState(draft.suiteId);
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
  const changed = useMemo(
    () =>
      !!suite &&
      !state!.loading &&
      !sameIds(
        chosen,
        suite.ids.filter((id) => known.has(id)),
      ),
    [suite, chosen, known, state],
  );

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
    events.onmessage = () => void load();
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
      localStorage.setItem('draft', JSON.stringify({ ids: [...selected], suiteId }));
    } catch {
      // The app still works without it.
    }
  }, [selected, suiteId]);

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
        const settings = suite?.settings ?? {};
        const saved = await post<SavedSuite>('suites', { name, ids: [...chosen], settings });
        await load();
        setSuiteId(saved.id);
        setToast({ message: `Saved ${saved.name}` });
      },
    });
  }

  async function saveChanges() {
    try {
      await put(`suites/${suite!.id}`, { ids: [...chosen] });
      await load();
      setToast({ message: `Saved ${suite!.name}` });
    } catch (error) {
      setToast({ message: (error as Error).message });
    }
  }

  const onSuites = page === '#suites';
  return (
    <>
      <header>
        <h1>Test Runner</h1>
        <nav aria-label="Main">
          <a href="#tests" aria-current={onSuites ? undefined : 'page'}>
            Tests
          </a>
          <a href="#suites" aria-current={onSuites ? 'page' : undefined}>
            My suites
          </a>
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
        ) : onSuites ? (
          <SuitesPage
            suites={state.suites}
            known={known}
            loading={!known.size}
            ask={setQuestion}
            tell={(message) => setToast({ message })}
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
