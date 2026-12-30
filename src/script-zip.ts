import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Entry } from 'yauzl';
import * as yauzl from 'yauzl';
import { UserError } from './suites.ts';

/** Added to every zip, so the receiver can see what is inside. */
export const versionFile = 'script-version.json';

export interface ScriptVersion {
  /** Short Git commit ID. */
  id: string;
  date: string;
}

export interface ScriptZip {
  version: ScriptVersion;
  files: Map<string, Buffer>;
}

const maxFiles = 10_000;
const maxBytes = 200 * 1024 * 1024;
const damaged = () => new UserError('This zip is damaged, or is not the right zip.');

/** Reads and checks the whole zip in memory. Nothing is written. */
export async function readScriptZip(content: Buffer, projectName: string): Promise<ScriptZip> {
  const files = await readZipFiles(content);
  const json = (name: string) => {
    try {
      return JSON.parse(files.get(name)!.toString('utf8'));
    } catch {
      throw damaged();
    }
  };
  const version = json(versionFile);
  if (json('package.json')?.name !== projectName) {
    throw new UserError('This zip belongs to another automation project.');
  }
  if (!files.has('package-lock.json')) throw damaged();
  if (!/^[0-9a-f]{7,40}$/.test(version?.id) || Number.isNaN(Date.parse(version?.date))) {
    throw damaged();
  }
  return { version: { id: version.id, date: version.date }, files };
}

export async function readZipFiles(content: Buffer): Promise<Map<string, Buffer>> {
  const files = new Map<string, Buffer>();
  const seen = new Set<string>();
  let bytes = 0;
  try {
    const zip = await yauzl.fromBufferPromise(content, { strictFileNames: true });
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName;
      checkEntry(entry);
      if (name.endsWith('/')) continue;
      // Windows does not see a difference between capital and small letters.
      if (seen.has(name.toLowerCase()) || seen.size >= maxFiles) throw damaged();
      seen.add(name.toLowerCase());

      const parts: Buffer[] = [];
      for await (const part of await zip.openReadStreamPromise(entry)) {
        bytes += (part as Buffer).length;
        if (bytes > maxBytes) throw new UserError('This zip is too large.');
        parts.push(part as Buffer);
      }
      files.set(name, Buffer.concat(parts));
    }
  } catch (error) {
    throw error instanceof UserError ? error : damaged();
  }
  return files;
}

/** Whether a path stays inside the project, and works on Windows. */
export const isSafePath = (name: string): boolean =>
  name.length <= 200 &&
  !name
    .split('/')
    .some(
      (part) =>
        !part ||
        /^\.+$/.test(part) ||
        /[. ]$/.test(part) ||
        /[<>:"|?*\\\p{Cc}]/u.test(part) ||
        /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part),
    );

/** Allows only plain files that stay inside the project and belong there. */
function checkEntry(entry: Entry): void {
  const name = entry.fileName.replace(/\/$/, '');
  const parts = name.split('/');
  const isLink = ((entry.externalFileAttributes >>> 16) & 0o170000) === 0o120000;
  if (isLink || !isSafePath(name)) throw damaged();
  const first = parts[0].toLowerCase();
  const last = parts.at(-1)!.toLowerCase();
  const isSecret = last.startsWith('.env') && last !== '.env.example';
  if (first === '.git' || parts.includes('node_modules') || isSecret) {
    throw new UserError(`This zip holds "${entry.fileName}", which must not be shared.`);
  }
}

export function writeFiles(files: Map<string, Buffer>, folder: string): void {
  for (const [name, content] of files) {
    const file = path.join(folder, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content, { flag: 'wx' });
  }
}
