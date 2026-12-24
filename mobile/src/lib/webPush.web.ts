import { router } from 'expo-router';

import { api } from './api';
import { API_URL } from './config';
import { useLang } from './i18n';
import { useStill, useTunes } from './sounds';
import type { News, Permit } from './webPush';

export type { News, Permit } from './webPush';

let worker: ServiceWorkerRegistration | null = null;
/** True when the server reaches this browser by itself, also with the tab closed. */
let pushed = false;
let listening = false;
const able = () => !!globalThis.Notification && !!navigator.serviceWorker && window.isSecureContext;

export const permit = (): Permit => (!able() ? 'no' : Notification.permission === 'granted' ? 'on' : Notification.permission === 'denied' ? 'blocked' : 'ask');

export async function askWeb(): Promise<Permit> {
  if (permit() === 'ask') await Notification.requestPermission();
  await startWeb();
  return permit();
}

const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const text = (raw: ArrayBuffer | null) => btoa(String.fromCharCode(...new Uint8Array(raw!))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** After signing in, where the person has allowed notifications. */
export async function startWeb() {
  if (permit() !== 'on') return;
  try {
    worker = await navigator.serviceWorker.register(API_URL === location.origin ? '/sw.js' : `/sw.js?api=${encodeURIComponent(API_URL)}`);
    hush();
    if (!listening) {
      listening = true;
      navigator.serviceWorker.addEventListener('message', (e) => {
        if (e.data?.type === 'go' && typeof e.data.path === 'string' && e.data.path.startsWith('/')) router.navigate(e.data.path);
      });
    }
    const { key } = await api<{ key: string }>('/api/web-push/');
    const mine = bytes(key);
    let sub = await worker.pushManager.getSubscription();
    // The server got a new key: the old subscription is of no use.
    const had = sub?.options.applicationServerKey;
    if (sub && had && text(had) !== key) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: mine });
    await api('/api/web-push/', { method: 'POST', body: { endpoint: sub.endpoint, p256dh: text(sub.getKey('p256dh')), auth: text(sub.getKey('auth')) } });
    pushed = true;
  } catch {
    pushed = false; // while a tab is open, it shows them by itself
  }
}

export async function stopWeb() {
  const was = pushed;
  pushed = false;
  try {
    const sub = await worker?.pushManager.getSubscription();
    if (!sub) return;
    if (was) await api('/api/web-push/', { method: 'DELETE', body: { endpoint: sub.endpoint } });
    await sub.unsubscribe();
  } catch {
    // the server forgets a browser that does not answer
  }
}

export function showOutside(news: News) {
  if (permit() !== 'on') return false;
  if (pushed) return true;
  const go = worker?.active;
  if (go) go.postMessage({ type: 'show', news: { ...news, lang: useLang.getState().lang } });
  else new Notification(news.title, { body: news.body, icon: news.photo ? API_URL + news.photo : '/favicon.ico' });
  return true;
}
/** Tells the service worker what must stay silent while Chalak is closed. */
export function hush() {
  const t = useTunes.getState();
  const go = worker?.active ?? worker?.waiting ?? worker?.installing;
  go?.postMessage({ type: 'hush', off: (Object.keys(t) as (keyof typeof t)[]).filter((k) => t[k] === 'off'), still: useStill.getState().still });
}
export const hideOutside = (tag: string) => worker?.active?.postMessage({ type: 'hide', tag });
