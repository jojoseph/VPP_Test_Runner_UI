import type { TestDetails } from '../src/details.ts';
import type { SavedResult } from '../src/result-store.ts';
import type { AppState } from '../src/server.ts';

let token = '';

async function request(method: string, path: string, body?: unknown): Promise<Response> {
  let response: Response;
  const isFile = body instanceof Blob;
  const type = isFile ? 'application/zip' : 'application/json';
  try {
    response = await fetch(`/api/${path}`, {
      method,
      headers: method === 'GET' ? {} : { 'Content-Type': type, 'X-Token': token },
      body: method === 'GET' ? undefined : isFile ? body : JSON.stringify(body ?? {}),
    });
  } catch {
    throw new Error('The app is not running. Start it again, then retry.');
  }
  if (!response.ok) throw new Error((await response.json()).message);
  return response;
}

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  return (await request(method, path, body)).json();
}

/** Saves a file on this PC through the browser. */
export function saveFile(content: Blob, name: string, extension: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(content);
  // PDFs keep the name of the suite as it is, without signs that Windows refuses.
  const clean =
    extension === 'pdf'
      ? name.replace(/[\\/:*?"<>|\p{Cc}]+/gu, '-').trim()
      : name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  link.download = `${clean || 'file'}.${extension}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export async function downloadPdf(path: string, name: string, body?: object): Promise<void> {
  const response = await request('POST', path, body);
  saveFile(await response.blob(), name, 'pdf');
}

/** Returns the name of the saved file. */
export async function downloadScripts(): Promise<string> {
  const response = await request('POST', 'scripts/create-zip');
  const name = response.headers.get('X-File-Name') ?? 'scripts';
  saveFile(await response.blob(), name, 'zip');
  return `${name}.zip`;
}

/** The key names the test, and its language if one was chosen. */
export const getDetails = (slot: string, key: string) =>
  send<TestDetails>('GET', `results/${slot}/tests/${encodeURIComponent(key)}`);
export const pictureAddress = (slot: string, key: string, index: number) =>
  `/api/results/${slot}/tests/${encodeURIComponent(key)}/pictures/${index}`;
export const getResult = (slot: string) => send<SavedResult>('GET', `results/${slot}`);

export async function loadState(): Promise<AppState> {
  const state = await send<AppState>('GET', 'state');
  token = state.token;
  return state;
}

export const post = <T>(path: string, body?: unknown) => send<T>('POST', path, body);
export const put = <T>(path: string, body: unknown) => send<T>('PUT', path, body);
export const remove = (path: string) => send('DELETE', path);
