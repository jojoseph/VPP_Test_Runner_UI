import { useEffect, useRef, useState, type ReactNode } from 'react';

export interface Question {
  title: string;
  body?: ReactNode;
  ok: string;
  /** Shows a text box with this starting value. */
  name?: string;
  /** Shows choices. The first one is chosen at the start. */
  choices?: { value: string; label: string }[];
  /** A thrown message is shown in the dialog, which stays open. */
  onOk: (answer: string) => void | Promise<void>;
}

export function Dialog({ question, onClose }: { question: Question; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [answer, setAnswer] = useState(question.name ?? question.choices?.[0].value ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    dialog.current!.showModal();
    dialog.current!.querySelector<HTMLInputElement>('#suite-name')?.select();
  }, []);

  async function submit() {
    setBusy(true);
    try {
      await question.onOk(answer);
      onClose();
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="dialog-title" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <h3 id="dialog-title">{question.title}</h3>
        {question.body}
        {question.name !== undefined && (
          <label>
            Suite name
            <input
              id="suite-name"
              value={answer}
              maxLength={60}
              autoComplete="off"
              onChange={(event) => setAnswer(event.target.value)}
            />
          </label>
        )}
        {question.choices?.map((choice) => (
          <label key={choice.value}>
            <input
              type="radio"
              name="choice"
              checked={answer === choice.value}
              onChange={() => setAnswer(choice.value)}
            />{' '}
            {choice.label}
          </label>
        ))}
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <div className="row">
          <button type="button" onClick={() => dialog.current!.close()}>
            Cancel
          </button>
          <button className="main" disabled={busy}>
            {question.ok}
          </button>
        </div>
      </form>
    </dialog>
  );
}
