import { stripVTControlCharacters } from 'node:util';

/** Removes launch links and tokens, so that messages are safe to show, save and share. */
export function redact(text: string): string {
  return stripVTControlCharacters(text)
    .replace(/https?:\/\/[^\s"'<>]*\?[^\s"'<>]*/gi, '[link removed]')
    .replace(/(token["']?\s*[=:]\s*["']?)[^\s"'&,}]+/gi, '$1[removed]')
    .replace(/\b[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, '[removed]');
}
