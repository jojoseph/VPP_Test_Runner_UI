export const plural = (count: number, word = 'test') =>
  `${count.toLocaleString('en-GB')} ${word}${count === 1 ? '' : 's'}`;

export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The first few IDs, for a message. */
export const someOf = (ids: string[]) =>
  ids.slice(0, 5).join(', ') + (ids.length > 5 ? ` and ${ids.length - 5} more` : '');
