import { useVirtualizer } from '@tanstack/react-virtual';
import { useMemo, useRef, useState } from 'react';
import { launchChoices } from './launch-forms.ts';
import type { SuiteName } from '../src/catalogue.ts';
import type { AppState } from '../src/server.ts';
import type { SavedSuite } from '../src/suites.ts';
import {
  buildRows,
  countSelected,
  filterTests,
  rangeIds,
  setSelected,
  type Filter,
} from './selection.ts';
import { capital, countLaunches, plural } from './text.ts';

const builtIn: [SuiteName, string][] = [
  ['regression', 'Every test'],
  ['sanity', 'One check for each requirement'],
  ['smoke', 'The essential journeys'],
];

const launches: [Filter['launch'], string, string][] = [
  ['', 'All tests', 'Every way to launch'],
  ...launchChoices.map(({ type, name, about }): (typeof launches)[number] => [type, name, about]),
];

interface Props {
  state: AppState;
  selected: ReadonlySet<string>;
  select: (next: ReadonlySet<string>, many: boolean) => void;
  filter: Filter;
  setFilter: (filter: Filter) => void;
  suite?: SavedSuite;
  changed: boolean;
  onSave: () => void;
  running: boolean;
  onRun: () => void;
  onPdf: () => void;
  onSaveNew: () => void;
  onCloseSuite: () => void;
}

export function TestsPage(props: Props) {
  const { state, selected, select, filter, setFilter, suite, changed } = props;
  const { tests, problems } = state.catalogue;
  const newIds = useMemo(() => new Set(state.newIds), [state.newIds]);
  const offered = useMemo(
    () => tests.filter((test) => !filter.launch || test.launch === filter.launch),
    [tests, filter.launch],
  );
  const areas = useMemo(() => [...new Set(offered.map((test) => test.area))], [offered]);
  const chosenLaunches = useMemo(
    () => countLaunches(tests.filter((test) => selected.has(test.id)).map((test) => test.launch)),
    [tests, selected],
  );

  // Areas start open when there are few tests. A search opens every area.
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const openAtStart = tests.length <= 200 || !!filter.words || !!filter.only;
  const isOpen = (area: string) => openAtStart !== toggled.has(area);

  const shown = useMemo(
    () => filterTests(tests, filter, selected, newIds),
    [tests, filter, selected, newIds],
  );
  const rows = buildRows(shown, isOpen);
  const shownSelected = countSelected(shown, selected);
  const allOpen = rows.every((row) => row.kind === 'test' || row.open);

  const list = useRef<HTMLDivElement>(null);
  const lastClicked = useRef('');
  const shift = useRef(false);
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => list.current,
    estimateSize: () => 44,
    overscan: 8,
    getItemKey: (index) => {
      const row = rows[index];
      return row.kind === 'area' ? `area ${row.area}` : row.test.id;
    },
  });

  function change(next: Partial<Filter>) {
    setFilter({ ...filter, ...next });
    setToggled(new Set());
    lastClicked.current = '';
    list.current?.scrollTo(0, 0);
  }

  function toggleTest(id: string, on: boolean) {
    const from = lastClicked.current;
    const ids = shift.current && from ? rangeIds(rows, from, id) : [id];
    lastClicked.current = id;
    select(setSelected(selected, ids, on), ids.length > 1);
  }

  const some = shownSelected > 0 && shownSelected < shown.length;
  return (
    <section id="tests">
      <h2 className="hidden">Tests</h2>
      <div className="launches" role="group" aria-label="How the game is launched">
        {launches.map(([type, name, about]) => (
          <button
            key={type}
            aria-pressed={filter.launch === type}
            onClick={() => change({ launch: type, area: '' })}
          >
            <b>{name}</b>
            <span>{about}</span>
          </button>
        ))}
      </div>
      <div className="suites">
        {builtIn.map(([name, about]) => {
          const inSuite = offered.filter((test) => test.suites.includes(name));
          return (
            <button
              key={name}
              aria-pressed={filter.suite === name}
              onClick={() => change({ suite: name })}
            >
              <b>{capital(name)}</b>
              <strong>{inSuite.length.toLocaleString('en-GB')}</strong>
              <span>
                {about}, {countSelected(inSuite, selected).toLocaleString('en-GB')} selected
              </span>
            </button>
          );
        })}
      </div>

      <div className="row filters">
        <input
          type="search"
          placeholder="Search by ID or words in the title"
          aria-label="Search tests"
          value={filter.words}
          onChange={(event) => change({ words: event.target.value })}
        />
        <select
          aria-label="Area"
          value={filter.area}
          onChange={(event) => change({ area: event.target.value })}
        >
          <option value="">All areas</option>
          {areas.map((area) => (
            <option key={area}>{area}</option>
          ))}
        </select>
        <select
          aria-label="Show"
          value={filter.only}
          onChange={(event) => change({ only: event.target.value as Filter['only'] })}
        >
          <option value="">Show all</option>
          <option value="selected">Selected only</option>
          <option value="new">New tests</option>
        </select>
      </div>

      {(state.catalogueError || problems.length > 0) && (
        <details className="notice">
          <summary>
            {state.catalogueError
              ? 'The test list could not be updated. The last good list is shown.'
              : `${plural(problems.length)} cannot be shown`}
          </summary>
          <pre>{state.catalogueError || problems.join('\n')}</pre>
        </details>
      )}

      <div className="row">
        <label className="row">
          <input
            id="all"
            type="checkbox"
            disabled={!shown.length}
            checked={shown.length > 0 && !some && shownSelected > 0}
            ref={(box) => {
              if (box) box.indeterminate = some;
            }}
            onChange={(event) =>
              select(
                setSelected(
                  selected,
                  shown.map((test) => test.id),
                  event.target.checked,
                ),
                true,
              )
            }
          />
          Select all {shown.length.toLocaleString('en-GB')} shown
        </label>
        {newIds.size > 0 && (
          <button
            className="link"
            onClick={() =>
              change({ suite: 'regression', words: '', area: '', launch: '', only: 'new' })
            }
          >
            Show {newIds.size.toLocaleString('en-GB')} new
          </button>
        )}
        <span className="push" />
        <button
          className="link"
          disabled={!rows.length}
          onClick={() => setToggled(new Set(allOpen === openAtStart ? areas : []))}
        >
          {allOpen ? 'Collapse all' : 'Expand all'}
        </button>
        {suite && (
          <button className="link" onClick={props.onCloseSuite}>
            Close suite
          </button>
        )}
        <button className="link" disabled={!selected.size} onClick={() => select(new Set(), true)}>
          Clear selection
        </button>
      </div>

      <div id="list" ref={list} tabIndex={-1}>
        {!rows.length && (
          <p className="empty">
            {state.loading
              ? 'Reading the test list…'
              : tests.length
                ? 'No tests match. Clear the search or choose another filter.'
                : 'No tests were found.'}
          </p>
        )}
        <div style={{ height: virtual.getTotalSize() }}>
          {virtual.getVirtualItems().map(({ index, key, start }) => {
            const row = rows[index];
            const position = { transform: `translateY(${start}px)` };
            if (row.kind === 'area') {
              const count = countSelected(row.tests, selected);
              const partly = count > 0 && count < row.tests.length;
              return (
                <div className="r g" key={key} style={position}>
                  <button
                    aria-expanded={row.open}
                    aria-label={`Show ${row.area} tests`}
                    onClick={() => setToggled(toggled.symmetricDifference(new Set([row.area])))}
                  >
                    {row.open ? '▾' : '▸'}
                  </button>
                  <label>
                    <input
                      type="checkbox"
                      checked={count === row.tests.length}
                      ref={(box) => {
                        if (box) box.indeterminate = partly;
                      }}
                      onChange={(event) =>
                        select(
                          setSelected(
                            selected,
                            row.tests.map((test) => test.id),
                            event.target.checked,
                          ),
                          true,
                        )
                      }
                    />
                    {row.area}
                  </label>
                  <span className="in">
                    {count} of {row.tests.length} selected
                  </span>
                </div>
              );
            }
            const { test } = row;
            const on = selected.has(test.id);
            return (
              <div className={on ? 'r t on' : 'r t'} key={key} style={position}>
                <label onClick={(event) => (shift.current = event.shiftKey)}>
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={(event) => toggleTest(test.id, event.target.checked)}
                  />
                  <span className="id">{test.id}</span>
                  <span className="ti" title={test.title}>
                    {capital(test.title)}
                  </span>
                </label>
                {newIds.has(test.id) && <span className="new">New</span>}
                <span className="in">{capital(test.suites.at(-1)!)}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="row bar">
        <div>
          <b id="count">
            {suite && `${suite.name}: `}
            {plural(selected.size)} selected{changed && ' (not saved)'}
          </b>
          {selected.size > 0 && <small className="muted"> {chosenLaunches}</small>}
        </div>
        <span className="push" />
        <button disabled={!selected.size} onClick={props.onPdf}>
          Test cases PDF
        </button>
        {suite && (
          <button disabled={!selected.size} onClick={props.onSaveNew}>
            Save as new suite
          </button>
        )}
        <button disabled={!selected.size || (!!suite && !changed)} onClick={props.onSave}>
          {suite ? 'Save changes' : 'Save as suite'}
        </button>
        <button className="main" disabled={!selected.size || props.running} onClick={props.onRun}>
          {props.state.update.step ? 'Updating…' : props.running ? 'Running…' : 'Run'}
        </button>
      </div>
    </section>
  );
}
