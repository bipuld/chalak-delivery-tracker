import { create } from 'zustand';

import { API_URL, loadServer } from './config';
import { sendFile } from './sendFile';
import { deleteSecret, getSecret, setSecret } from './secure';
import { setCountry } from './region';
import type { User } from './types';

interface Tokens { access: string; refresh: string }
/** `moved`: signed out because a driver's account was opened on another device. */
interface Session { ready: boolean; user: User | null; moved: boolean }

export const useSession = create<Session>(() => ({ ready: false, user: null, moved: false }));
export const currentUser = () => useSession.getState().user;

let tokens: Tokens | null = null;
let loading: Promise<void> | null = null;

/** Safe to call many times. The background location task calls it when it starts the app by itself. */
export function loadSession() {
  loading ??= (async () => {
    try {
      await loadServer();
      const [t, u] = await Promise.all([getSecret('tokens'), getSecret('user')]);
      if (t && u) {
        tokens = JSON.parse(t);
        const user: User = JSON.parse(u);
        setCountry(user.country);
        useSession.setState({ user });
      }
    } catch {
      // Unreadable storage: the person signs in again.
    }
    useSession.setState({ ready: true });
  })();
  return loading;
}

export async function setUser(user: User) {
  setCountry(user.country);
  await setSecret('user', JSON.stringify(user));
  useSession.setState({ user });
}

export async function startSession(r: Tokens & { user: User }) {
  tokens = { access: r.access, refresh: r.refresh };
  await setSecret('tokens', JSON.stringify(tokens));
  useSession.setState({ moved: false });
  await setUser(r.user);
}

export async function clearSession() {
  tokens = null;
  await Promise.all([deleteSecret('tokens'), deleteSecret('user')]);
  useSession.setState({ user: null });
}

export const refreshToken = () => tokens?.refresh;

/** `status` 0 means the server could not be reached. */
export class ApiError extends Error {
  constructor(public status: number, public body: Record<string, unknown> = {}) {
    super(`API ${status}`);
  }
  get offline() {
    return this.status === 0;
  }
  /** The server's message for a field, or the first message of any kind. */
  field(name?: string): string | undefined {
    const value = name ? this.body[name] : Object.values(this.body)[0];
    const first = Array.isArray(value) ? value[0] : value;
    return typeof first === 'string' ? first : undefined;
  }
}

interface Options { method?: string; body?: unknown; auth?: boolean }

async function send(path: string, { method = 'GET', body, auth = true }: Options) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 20000);
  try {
    return await fetch(API_URL + path, {
      method,
      signal: stop.signal,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(auth && tokens ? { Authorization: `Bearer ${tokens.access}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0);
  } finally {
    clearTimeout(timer);
  }
}

let refreshing: Promise<boolean> | null = null;

/** One refresh at a time: each refresh token works only once. */
function refresh() {
  refreshing ??= (async () => {
    const used = tokens?.refresh;
    if (!used) return false;
    const r = await send('/api/auth/refresh/', { method: 'POST', body: { refresh: used }, auth: false });
    if (r.status === 401) {
      if (tokens?.refresh === used) await clearSession();
      return false;
    }
    if (!r.ok) throw new ApiError(r.status);
    if (tokens?.refresh !== used) return false; // signed out meanwhile
    tokens = { ...tokens, ...(await r.json()) };
    await setSecret('tokens', JSON.stringify(tokens));
    return true;
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

export async function request(path: string, options: Options = {}): Promise<Response> {
  const used = tokens?.access;
  let r = await send(path, options);
  if (r.status === 401 && options.auth !== false && tokens) {
    if (tokens.access !== used || (await refresh())) r = await send(path, options);
    // Refreshing worked but this person is still refused: password changed or account closed.
    if (r.status === 401) {
      const why: { code?: string } = await r.clone().json().catch(() => ({}));
      await clearSession();
      if (why.code === 'other_device') useSession.setState({ moved: true });
    }
  }
  if (!r.ok) {
    let body = {};
    try {
      body = await r.json();
    } catch {
      // not JSON
    }
    throw new ApiError(r.status, body);
  }
  return r;
}

export async function api<T>(path: string, options?: Options): Promise<T> {
  const r = await request(path, options);
  return r.status === 204 ? (undefined as T) : r.json();
}

/** Sends a file. Large ones may take minutes, so there is no time limit here. */
export async function upload<T>(path: string, uri: string, onProgress: (part: number) => void): Promise<T> {
  const attempt = () =>
    sendFile(API_URL + path, uri, { 'Content-Type': 'application/octet-stream', Authorization: `Bearer ${tokens?.access}` }, onProgress).catch(() => {
      throw new ApiError(0);
    });
  const used = tokens?.access;
  let r = await attempt();
  if (r.status === 401 && tokens && (tokens.access !== used || (await refresh()))) r = await attempt();
  let body = {};
  try {
    body = JSON.parse(r.body);
  } catch {
    // not JSON
  }
  if (r.status < 200 || r.status > 299) throw new ApiError(r.status, body);
  return body as T;
}

/** What someone signs in with: a phone number without spaces, or an email address. */
export const account = (typed: string) => (typed.includes('@') ? typed.trim() : typed.replace(/[\s().-]/g, ''));
