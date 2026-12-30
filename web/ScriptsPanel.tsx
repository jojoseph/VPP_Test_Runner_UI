import { useRef, useState } from 'react';
import type { AppState, ZipCheck } from '../src/server.ts';
import { dateTime } from '../src/summary.ts';
import { downloadScripts, post } from './api.ts';
import type { Question } from './Dialog.tsx';

interface Props {
  state: AppState;
  ask: (question: Question) => void;
  tell: (message: string) => void;
  reload: () => Promise<void>;
}

/** Shows the version of the test scripts and updates them. */
export function ScriptsPanel({ state, ask, tell, reload }: Props) {
  const { scripts, update, run } = state;
  const picker = useRef<HTMLInputElement>(null);
  const [making, setMaking] = useState(false);
  const busy = !!update.step || !!run;

  async function attempt(action: () => Promise<unknown>) {
    try {
      await action();
    } catch (error) {
      tell((error as Error).message);
    }
  }

  function getLatest() {
    ask({
      title: 'Get the latest scripts?',
      body: (
        <p>
          The new version is checked first. If anything is wrong, you keep the version you have now.
        </p>
      ),
      ok: 'Get latest scripts',
      onOk: async () => {
        await post('scripts/get-latest');
        await reload();
      },
    });
  }

  const createZip = () =>
    attempt(async () => {
      setMaking(true);
      try {
        tell(`${await downloadScripts()} is in your Downloads folder`);
      } finally {
        setMaking(false);
      }
    });

  const chooseZip = (file: File) =>
    attempt(async () => {
      const { version, older } = await post<ZipCheck>('scripts/check-zip', file);
      ask({
        title: 'Install these scripts?',
        body: (
          <>
            <p>
              Version {version.id}, {dateTime(version.date)}
            </p>
            {scripts.edited && (
              <p className="err">
                You added or changed tests on this PC, and this version replaces them. Choose
                Cancel, then Share my changes, and add that file again after the installation.
              </p>
            )}
            {older && <p className="err">This version is older than the one on this PC.</p>}
            <p>
              A zip holds code that runs on this PC, and the app cannot prove that it is safe.
              Continue only if you got it from a colleague you know.
            </p>
          </>
        ),
        ok: 'Install',
        onOk: async () => {
          await post('scripts/install-zip', file);
          await reload();
        },
      });
    });

  return (
    <div className="part">
      <h3>Test scripts</h3>
      <p className="muted">
        {scripts.version
          ? `Version ${scripts.version.id}, ${dateTime(scripts.version.date)}`
          : 'Version not known'}
        {scripts.branch && `, branch ${scripts.branch}`}
      </p>
      {update.step ? (
        <p role="status">
          <b>{update.step}…</b> Keep the app open.
        </p>
      ) : (
        update.result && (
          <p role="status" className={update.result.ok ? undefined : 'err'}>
            {update.result.message}
          </p>
        )
      )}
      {scripts.source === 'git' ? (
        <>
          {scripts.edited && (
            <p>
              The scripts on this PC have changes that are not committed. A zip leaves them out. To
              send them to a colleague, choose Share my changes.
            </p>
          )}
          <div className="row">
            <button disabled={busy} onClick={getLatest}>
              Get latest scripts
            </button>
            <button disabled={!!update.step || making} onClick={createZip}>
              {making ? 'Creating zip…' : 'Create zip to share'}
            </button>
          </div>
        </>
      ) : (
        <div className="row">
          <button disabled={busy} onClick={() => picker.current!.click()}>
            Install from zip
          </button>
          <input
            ref={picker}
            type="file"
            accept=".zip"
            aria-label="Zip with scripts"
            hidden
            onChange={(event) => {
              const [file] = event.target.files!;
              if (file) void chooseZip(file);
              event.target.value = '';
            }}
          />
        </div>
      )}
    </div>
  );
}
