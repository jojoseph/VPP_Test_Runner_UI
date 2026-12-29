import type { SavedResult } from '../src/result-store.ts';
import type { AppState } from '../src/server.ts';

let token = '';

async function request(method: string, path: string, body?: unknown): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`/api/${path}`, {
      method,
      headers: method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-Token': token },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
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
  const clean = name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  link.download = `${clean || 'file'}.${extension}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export async function downloadPdf(path: string, name: string, body?: object): Promise<void> {
  const response = await request('POST', path, body);
  saveFile(await response.blob(), name, 'pdf');
}

export const getResult = (slot: string) => send<SavedResult>('GET', `results/${slot}`);

export async function loadState(): Promise<AppState> {
  const state = await send<AppState>('GET', 'state');
  token = state.token;
  return state;
}

export const post = <T>(path: string, body?: unknown) => send<T>('POST', path, body);
export const put = <T>(path: string, body: unknown) => send<T>('PUT', path, body);
export const remove = (path: string) => send('DELETE', path);
