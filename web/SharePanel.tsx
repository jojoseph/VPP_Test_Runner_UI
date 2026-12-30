import { useRef, useState } from 'react';
import type { FileState } from '../src/changes.ts';
import type { AppState, ChangesCheck, MyChanges } from '../src/server.ts';
import type { SavedSuite } from '../src/suites.ts';
import { dateTime, fileTime } from '../src/summary.ts';
import { post, saveFile } from './api.ts';
import type { Question } from './Dialog.tsx';
import { someOf } from './text.ts';

interface Props {
  state: AppState;
  ask: (question: Question) => void;
  tell: (message: string) => void;
  reload: () => Promise<void>;
}

interface Choice {
  paths: Set<string>;
  suiteIds: Set<string>;
}

const files = (count: number) => `${count} ${count === 1 ? 'file' : 'files'}`;

/** Tick boxes for what to share. The choice is kept outside, for the button of the message. */
function ShareList({
  mine,
  suites,
  choice,
}: {
  mine: MyChanges;
  suites: SavedSuite[];
  choice: Choice;
}) {
  const [, redraw] = useState(0);
  const box = (set: Set<string>, key: string, label: string, note: string) => (
    <label key={key}>
      <input
        type="checkbox"
        checked={set.has(key)}
        onChange={(event) => {
          if (event.target.checked) set.add(key);
          else set.delete(key);
          redraw((count) => count + 1);
        }}
      />{' '}
      {label} {note && <small>{note}</small>}
    </label>
  );
  const setAll = (on: boolean) => {
    choice.paths.clear();
    if (on) for (const { path } of mine.files) choice.paths.add(path);
    redraw((count) => count + 1);
  };
  return (
    <>
      <p>
        Your colleague gets the ticked items in one file. Keep files ticked that your tests need.
      </p>
      <fieldset className="share">
        <legend>Test files that you added or changed ({mine.files.length})</legend>
        {mine.files.length > 0 ? (
          <div className="row">
            <button type="button" onClick={() => setAll(true)}>
              All
            </button>
            <button type="button" onClick={() => setAll(false)}>
              None
            </button>
          </div>
        ) : (
          <p className="muted">None</p>
        )}
        {mine.files.map(({ path, isNew, tests }) =>
          box(
            choice.paths,
            path,
            path,
            [isNew ? 'New' : 'Changed', tests.length > 0 && someOf(tests)]
              .filter(Boolean)
              .join(', '),
          ),
        )}
      </fieldset>
      {mine.deleted.length > 0 && (
        <p className="muted">
          You deleted {someOf(mine.deleted)}. Files are not deleted on the other PC.
        </p>
      )}
      <fieldset className="share">
        <legend>Suites ({suites.length})</legend>
        {suites.length ? (
          suites.map(({ id, name }) => box(choice.suiteIds, id, name, ''))
        ) : (
          <p className="muted">None</p>
        )}
      </fieldset>
    </>
  );
}

const meanings: [FileState, string][] = [
  ['new', 'New'],
  ['update', 'Newer than yours'],
  ['merged', 'Changed by both of you, and joined'],
  ['clash', 'Changed by both of you in the same lines'],
  ['same', 'Already the same'],
];

function CheckList({ check }: { check: ChangesCheck }) {
  return (
    <>
      <p>Shared on {dateTime(check.created)}.</p>
      <ul>
        {meanings.map(([state, label]) => {
          const paths = check.files.filter((file) => file.state === state).map(({ path }) => path);
          if (!paths.length) return null;
          return (
            <li key={state} className={state === 'clash' ? 'err' : undefined}>
              {label}: {state === 'same' ? files(paths.length) : someOf(paths)}
            </li>
          );
        })}
        {check.suites.length > 0 && <li>Suites: {someOf(check.suites)}</li>}
      </ul>
      {check.suiteClashes.length > 0 && (
        <p>
          You already have {someOf(check.suiteClashes)}. Both are kept, and the new one gets a
          number.
        </p>
      )}
      <p>
        Test files hold code that runs on this PC, and the app cannot prove that it is safe.
        Continue only if you got the file from a colleague you know.
      </p>
      {check.files.some((file) => file.state === 'clash') && (
        <p>
          <b>For lines that you both changed:</b>
        </p>
      )}
    </>
  );
}

/** Shares new and changed tests with other QAs, and adds theirs. */
export function SharePanel({ state, ask, tell, reload }: Props) {
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const blocked = busy || !!state.update.step;

  async function attempt(action: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      tell((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const share = () =>
    attempt(async () => {
      const mine = await post<MyChanges>('changes/list');
      const choice: Choice = {
        paths: new Set(mine.files.map((file) => file.path)),
        suiteIds: new Set(),
      };
      ask({
        title: 'Share my changes',
        body: <ShareList mine={mine} suites={state.suites} choice={choice} />,
        ok: 'Create file',
        onOk: async () => {
          const file = await post<object>('changes/create', {
            paths: [...choice.paths],
            suiteIds: [...choice.suiteIds],
          });
          const name = `test-changes ${fileTime(new Date().toISOString())}`;
          saveFile(new Blob([JSON.stringify(file, null, 1)]), name, 'json');
          tell('The file is in your Downloads folder. Send it to your colleagues.');
        },
      });
    });

  const add = (file: File) =>
    attempt(async () => {
      const text = await file.text();
      const check = await post<ChangesCheck>('changes/check', { text });
      const clashes = check.files.some((item) => item.state === 'clash');
      ask({
        title: 'Add these changes?',
        body: <CheckList check={check} />,
        choices: clashes
          ? [
              { value: 'mine', label: 'Keep my file' },
              { value: 'theirs', label: "Use my colleague's file" },
            ]
          : undefined,
        ok: 'Add',
        onOk: async (clash) => {
          await post('changes/add', { text, clash, suiteClash: 'both' });
          await reload();
        },
      });
    });

  const undo = () =>
    ask({
      title: 'Undo the added changes?',
      body: <p>Your scripts go back to how they were before {dateTime(state.canUndo!)}.</p>,
      ok: 'Undo',
      onOk: async () => {
        await post('changes/undo');
        await reload();
      },
    });

  return (
    <div className="part">
      <h3>Work with other QAs</h3>
      <p className="muted">
        Share the tests and suites that you made, without Git. Their changes are joined with yours.
      </p>
      <div className="row">
        <button disabled={blocked} onClick={() => void share()}>
          Share my changes
        </button>
        <button disabled={blocked || !!state.run} onClick={() => picker.current!.click()}>
          Add a colleague's changes
        </button>
        {state.canUndo && (
          <button disabled={blocked || !!state.run} onClick={undo}>
            Undo added changes
          </button>
        )}
        <input
          ref={picker}
          type="file"
          accept=".json"
          aria-label="File with changes"
          hidden
          onChange={(event) => {
            const [file] = event.target.files!;
            if (file) void add(file);
            event.target.value = '';
          }}
        />
      </div>
    </div>
  );
}
