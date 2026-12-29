import { useRef, useState } from 'react';
import type { AppState, SavedProfile } from '../src/server.ts';
import { post } from './api.ts';
import type { Question } from './Dialog.tsx';
import { plural } from './text.ts';

interface Props {
  state: AppState;
  ask: (question: Question) => void;
  tell: (message: string) => void;
  onImported: (slot: string) => Promise<void>;
}

/** Prepares a suite for GitHub Actions, and shows the results of a pipeline run. */
export function PipelinePage({ state, ask, tell, onImported }: Props) {
  const { suites, scripts, pipelineUrl } = state;
  const picker = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState('');
  const [profile, setProfile] = useState('');
  const suite = suites.find((item) => item.id === chosen) ?? suites[0];

  async function attempt(action: () => Promise<void>) {
    try {
      await action();
    } catch (error) {
      tell((error as Error).message);
    }
  }

  const save = () =>
    attempt(async () => {
      const send = (replace: boolean) =>
        post<SavedProfile>('profiles', { suiteId: suite.id, replace });
      const answer = await send(false);
      if (!answer.exists) return setProfile(answer.name);
      ask({
        title: `Replace the profile ${answer.name}?`,
        body: <p>A profile with this name holds other tests or settings.</p>,
        ok: 'Replace',
        onOk: async () => setProfile((await send(true)).name),
      });
    });

  const importFile = (file: File) =>
    attempt(async () => {
      const { slot } = await post<{ slot: string }>('results/import', file);
      await onImported(slot);
    });

  const file = `run-profiles/${profile}.json`;
  return (
    <section id="pipeline">
      <h2>CI/CD</h2>
      <p className="muted">
        Run a saved suite in GitHub Actions, on the QA machine instead of this PC.
      </p>
      <div className="steps">
        <h3>1. Save the suite as a profile</h3>
        {scripts.source !== 'git' ? (
          <p>This needs a PC that gets its scripts from Git. Ask a colleague who uses Git.</p>
        ) : !suites.length ? (
          <p>Save a suite on the Tests screen first.</p>
        ) : (
          <>
            <p>Values saved only on this PC, in the .env file, are not included.</p>
            <div className="row">
              <select
                aria-label="Suite"
                value={suite.id}
                onChange={(event) => {
                  setChosen(event.target.value);
                  setProfile('');
                }}
              >
                {suites.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}, {plural(item.ids.length)}
                  </option>
                ))}
              </select>
              <button className="main" onClick={save}>
                Save profile
              </button>
            </div>
          </>
        )}

        {profile && (
          <>
            <h3>2. Send the profile to GitHub</h3>
            <p>
              Saved as <b>{file}</b>. Commit and push it with your Git program, or run this in the
              scripts folder:
            </p>
            <pre>{`git add ${file}\ngit commit -m "Add run profile ${profile}" -- ${file}\ngit push`}</pre>
          </>
        )}

        <h3>{profile ? '3' : '2'}. Start the run on GitHub</h3>
        <p>
          Choose <b>Run workflow</b>
          {scripts.branch && (
            <>
              , the branch <b>{scripts.branch}</b>
            </>
          )}
          {profile ? (
            <>
              {' '}
              and enter the profile <b>{profile}</b>.
            </>
          ) : (
            ' and enter the profile name. Leave it empty to run every game test.'
          )}
        </p>
        <a className="button" href={pipelineUrl} target="_blank" rel="noreferrer">
          Open GitHub Actions
        </a>

        <h3>{profile ? '4' : '3'}. Show the results here</h3>
        <p>
          When the run ends, download <b>test-summary</b> from its page on GitHub. The results
          replace the latest results of the suite with the same name.
        </p>
        <button onClick={() => picker.current!.click()}>Import results</button>
        <input
          ref={picker}
          type="file"
          accept=".zip,.json"
          hidden
          onChange={(event) => {
            const [picked] = event.target.files!;
            if (picked) void importFile(picked);
            event.target.value = '';
          }}
        />
      </div>
    </section>
  );
}
