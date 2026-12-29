import type { AppState } from '../src/server.ts';

let token = '';

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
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
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.message);
  return answer;
}

export async function loadState(): Promise<AppState> {
  const state = await send<AppState>('GET', 'state');
  token = state.token;
  return state;
}

export const post = <T>(path: string, body?: unknown) => send<T>('POST', path, body);
export const put = <T>(path: string, body: unknown) => send<T>('PUT', path, body);
export const remove = (path: string) => send('DELETE', path);
