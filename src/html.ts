// Small helpers for the pages that become PDFs.
const escapes: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
export const safe = (text: string | number) =>
  String(text).replace(/[&<>"']/g, (sign) => escapes[sign]);
export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function table(headings: string[], rows: (string | number)[][]): string {
  const line = (tag: string, cells: (string | number)[]) =>
    `<tr>${cells.map((cell) => `<${tag}>${safe(cell)}</${tag}>`).join('')}</tr>`;
  return `<table><thead>${line('th', headings)}</thead><tbody>${rows
    .map((row) => line('td', row))
    .join('')}</tbody></table>`;
}
