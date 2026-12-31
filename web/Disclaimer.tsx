import { useEffect, useRef, useState } from 'react';
import { disclaimer } from './disclaimer.ts';

/** A footer link that opens the Disclaimer in a pop-up. The wording lives in the locked
 * `disclaimer.ts`; this component only shows it. The dialog is in the page only while it is open,
 * so its buttons do not clash with other dialogs. */
export function Disclaimer() {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  return (
    <footer>
      <button type="button" className="link" onClick={() => setOpen(true)}>
        Disclaimer
      </button>
      {open && (
        <dialog ref={dialog} aria-labelledby="disclaimer-title" onClose={() => setOpen(false)}>
          <h3 id="disclaimer-title">{disclaimer.title}</h3>
          {disclaimer.paragraphs.map((text) => (
            <p key={text}>{text}</p>
          ))}
          <p>
            <b>Email:</b> <a href={`mailto:${disclaimer.email}`}>{disclaimer.email}</a>
          </p>
          <div className="row">
            <button type="button" className="main" onClick={() => dialog.current?.close()}>
              Close
            </button>
          </div>
        </dialog>
      )}
    </footer>
  );
}
