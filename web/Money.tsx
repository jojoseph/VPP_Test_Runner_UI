import { Fragment } from 'react';
import type { MoneyRow } from '../src/details.ts';
import { moneyCells, moneyColumns, moneyNotes, moneyTotals } from '../src/money.ts';
import { languageName, type Language } from './Languages.tsx';

export function Money({ rows, languages }: { rows: MoneyRow[]; languages: Language[] }) {
  return (
    <section className="card money" aria-label="Money of the bets">
      <h3>Money of the bets</h3>
      {moneyNotes(rows).map(({ text, isWrong }) => (
        <p key={text} className={isWrong ? 'wrong' : 'muted'}>
          {text}
        </p>
      ))}
      <div className="wide">
        <table>
          <thead>
            <tr>
              {moneyColumns.map((name) => (
                <th key={name}>{name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const { id, bet, values } = moneyCells(row);
              const isWrong = row.problems.length > 0;
              return (
                <Fragment key={index}>
                  <tr className={isWrong ? 'wrong' : undefined}>
                    <td>
                      {id}
                      {row.language && <small>{languageName(languages, row.language)}</small>}
                    </td>
                    <td className="bet">
                      {bet[0]}
                      <small>{bet[1]}</small>
                    </td>
                    {values.map((value, column) => (
                      <td key={column}>{value}</td>
                    ))}
                  </tr>
                  {isWrong && (
                    <tr className="wrong why">
                      <td />
                      <td colSpan={moneyColumns.length - 1}>{row.problems.join('. ')}.</td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            {moneyTotals(rows).map((total, index) => (
              <tr key={index}>
                <th>Total</th>
                <td>
                  {total.bets} accepted {total.bets === 1 ? 'bet' : 'bets'}
                </td>
                <td />
                <td>{total.stakes}</td>
                <td>{total.payouts}</td>
                <td colSpan={3} />
                <td>{total.paid}</td>
                <td colSpan={2} />
              </tr>
            ))}
          </tfoot>
        </table>
      </div>
    </section>
  );
}
