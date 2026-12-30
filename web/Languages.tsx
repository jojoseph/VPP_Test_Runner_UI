import { useState } from 'react';
import type { SavedResult } from '../src/result-store.ts';
import { duration, resultsByLanguage, statusOrder } from '../src/summary.ts';
import { capital, plural } from './text.ts';

export interface Language {
  code: string;
  name: string;
}

export const languageName = (languages: Language[], code: string) =>
  languages.find((language) => language.code === code)?.name ?? code;

interface PickerProps {
  languages: Language[];
  /** Codes with commas between them. */
  value?: string;
  onChange: (value?: string) => void;
}

/** Tick boxes for the languages. The order of the list is kept. */
export function LanguagePicker({ languages, value, onChange }: PickerProps) {
  const chosen = new Set(value ? value.split(',') : []);
  const set = (next: Set<string>) => {
    // A language that left the scripts stays until the user removes it with "None".
    const known = languages.map(({ code }) => code).filter((code) => next.has(code));
    onChange(known.join(',') || undefined);
  };
  return (
    <fieldset className="languages w">
      <legend>Languages</legend>
      <div className="row">
        <small>Every test runs once in each. None ticked: the usual language of the game.</small>
        <span className="push" />
        <button type="button" onClick={() => set(new Set(languages.map(({ code }) => code)))}>
          All
        </button>
        <button type="button" disabled={!chosen.size} onClick={() => onChange(undefined)}>
          None
        </button>
      </div>
      <div className="grid">
        {languages.map(({ code, name }) => (
          <label key={code}>
            <input
              type="checkbox"
              checked={chosen.has(code)}
              onChange={(event) => {
                const next = new Set(chosen);
                if (event.target.checked) next.add(code);
                else next.delete(code);
                set(next);
              }}
            />{' '}
            {name} <small>{code}</small>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** The languages of one run, with the time that they need. */
export function RunLanguages({
  languages,
  start,
  tests,
  seconds,
  how,
  onChange,
}: {
  languages: Language[];
  start?: string;
  tests: number;
  /** Time in one language. */
  seconds: number;
  /** For example "1 browser". */
  how: string;
  onChange: (value?: string) => void;
}) {
  const [value, setValue] = useState(start);
  const count = value ? value.split(',').length : 1;
  return (
    <>
      {languages.length > 0 && (
        <LanguagePicker
          languages={languages}
          value={value}
          onChange={(next) => {
            setValue(next);
            onChange(next);
          }}
        />
      )}
      <p>
        {count > 1 && `${plural(tests)} in ${count} languages is ${plural(tests * count)}. `}
        With {how}, this takes about {duration(seconds * count)}.
      </p>
    </>
  );
}

/** Results for each language. Choosing one shows only its tests below. */
export function LanguageResults({
  result,
  languages,
  chosen,
  choose,
}: {
  result: SavedResult;
  languages: Language[];
  chosen: string;
  choose: (code: string) => void;
}) {
  const lines = resultsByLanguage(result);
  if (!lines.length) return null;
  return (
    <section className="card" aria-label="Results by language">
      <h3>Results by language</h3>
      <p className="muted">Choose a language to see only its tests below.</p>
      <table>
        <thead>
          <tr>
            <th>Language</th>
            {statusOrder.map((status) => (
              <th key={status}>{capital(status)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.map(({ code, counts }) => (
            <tr key={code}>
              <td>
                <button
                  aria-pressed={chosen === code}
                  onClick={() => choose(chosen === code ? '' : code)}
                >
                  {languageName(languages, code)}
                </button>
              </td>
              {statusOrder.map((status) => (
                <td key={status} className={status === 'failed' && counts.failed ? 'err' : ''}>
                  {counts[status]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {chosen && <button onClick={() => choose('')}>Show all languages</button>}
    </section>
  );
}
