import type { MoneyRow } from './details.ts';

export const moneyColumns = [
  'Test',
  'Bet',
  'Price',
  'Stake',
  'Payout',
  'Balance before',
  'After the bet',
  'Result',
  'Paid',
  'After the result',
  'History',
];

const amount = (row: MoneyRow, value?: number) =>
  value === undefined
    ? '–'
    : `${row.symbol}${value.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The cells of one bet, in the order of the columns. The bet itself has two lines. */
export function moneyCells(row: MoneyRow): { id: string; bet: string[]; values: string[] } {
  return {
    id: row.id,
    bet: [
      [row.game, row.event].filter(Boolean).join(', '),
      [row.market, row.selection].filter(Boolean).join(': '),
    ],
    values: [
      row.price || '–',
      amount(row, row.stake),
      amount(row, row.shown ?? row.payout),
      amount(row, row.before),
      amount(row, row.afterBet),
      row.state,
      amount(row, row.paid),
      amount(row, row.afterResult),
      row.history ?? 'Not checked',
    ],
  };
}

/** The sums of the accepted bets, one for each currency. */
export function moneyTotals(rows: MoneyRow[]) {
  const accepted = rows.filter((row) => row.state !== 'Not accepted');
  return [...new Set(accepted.map((row) => row.symbol))].map((symbol) => {
    const own = accepted.filter((row) => row.symbol === symbol);
    const sum = (read: (row: MoneyRow) => number | undefined) =>
      amount(
        own[0],
        own.reduce((total, row) => total + (read(row) ?? 0), 0),
      );
    return {
      bets: own.length,
      stakes: sum((row) => row.stake),
      payouts: sum((row) => row.shown ?? row.payout),
      paid: sum((row) => row.paid),
    };
  });
}

/** What the reader must know before trusting the table. */
export function moneyNotes(rows: MoneyRow[]): { text: string; isWrong: boolean }[] {
  const wrong = rows.filter((row) => row.problems.length).length;
  const open = rows.filter((row) => row.state === 'Open').length;
  const notes = [
    {
      text: wrong
        ? `Something is wrong with ${wrong} of ${rows.length} bets.`
        : 'No wrong amount was found.',
      isWrong: wrong > 0,
    },
  ];
  const add = (text: string) => notes.push({ text, isWrong: false });
  if (!rows.some((row) => row.state === 'Won')) {
    add('No bet won during the run, so a payment could not be checked.');
  }
  if (open) {
    add(`${open} of ${rows.length} bets had no result yet when their test ended.`);
  }
  return notes;
}
