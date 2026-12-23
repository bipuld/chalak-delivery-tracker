import { create } from 'zustand';

import { ApiError, api, currentUser } from './api';
import { t } from './i18n';
import { cache } from './queries';
import { startRing, stopRing } from './sounds';
import { toast } from './toasts';
import type { Call, CallSetup } from './types';

/** `setup` is there once both people have joined. */
export const useCall = create<{ call: Call | null; setup: CallSetup | null }>(() => ({ call: null, setup: null }));
const RING_MS = 45000;
let timer: ReturnType<typeof setTimeout> | undefined;

const now = () => useCall.getState().call;
function clear() {
  clearTimeout(timer);
  stopRing();
  useCall.setState({ call: null, setup: null });
  void cache.invalidateQueries({ queryKey: ['calls'] });
}
const forMe = (c: Call) => {
  const me = currentUser();
  return !!me && c.caller !== me.id && (c.driver === me.id || (me.role === 'dispatcher' && c.caller === c.driver));
};

/** Every change of a call arrives here, from the live link or from our own requests. */
export function onCall(c: Call) {
  const me = currentUser()?.id;
  const current = now();
  if (c.state === 'ringing') {
    if (current || (c.caller !== me && !forMe(c))) return;
    useCall.setState({ call: c, setup: null });
    startRing(c.caller !== me);
    clearTimeout(timer);
    timer = setTimeout(() => (c.caller === me ? void hangUp() : now()?.id === c.id && clear()), RING_MS);
    return;
  }
  if (current?.id !== c.id) return void cache.invalidateQueries({ queryKey: ['calls'] });
  if (c.state === 'active') {
    if (c.caller !== me && c.answered_by !== me) {
      clear();
      if (c.answered_by_name) toast(t('call.taken'), c.answered_by_name);
      return;
    }
    if (current.state === 'active') return;
    clearTimeout(timer);
    stopRing();
    useCall.setState({ call: c });
    api<CallSetup>(`/api/calls/${c.id}/setup/`, { method: 'POST' })
      .then((setup) => now()?.id === c.id && useCall.setState({ setup }))
      .catch(() => void hangUp());
    return;
  }
  clear();
  if (c.caller === me && c.state === 'declined') toast(t('call.declined'), other(c));
  if (c.caller === me && c.state === 'missed') toast(t('call.noAnswer'), other(c));
}

/** The name to show: the driver for the office, the dispatcher or the office for the driver. */
export function other(c: Call) {
  const me = currentUser();
  if (me?.id !== c.driver) return c.driver_name;
  if (c.caller !== c.driver) return c.caller_name;
  return c.answered_by_name || me.company_name;
}

export async function startCall(driver: number, video: boolean) {
  if (now()) return;
  try {
    onCall(await api<Call>('/api/calls/', { method: 'POST', body: { driver, video } }));
  } catch (e) {
    toast(t('call.cannot'), e instanceof ApiError && e.status === 409 ? t('call.busy') : t('error.offline'));
  }
}
export async function answer() {
  const c = now();
  if (!c) return;
  stopRing();
  try {
    onCall(await api<Call>(`/api/calls/${c.id}/answer/`, { method: 'POST' }));
  } catch {
    clear();
    toast(t('call.over'), other(c));
  }
}
export async function decline() {
  const c = now();
  clear();
  if (c) await api(`/api/calls/${c.id}/decline/`, { method: 'POST' }).catch(() => undefined);
}
export async function hangUp() {
  const c = now();
  clear();
  if (c) await api(`/api/calls/${c.id}/end/`, { method: 'POST' }).catch(() => undefined);
}
/** For an app that was opened by the notification while it still rings. */
export async function checkRinging() {
  const calls = await api<Call[]>('/api/calls/').catch(() => []);
  const c = calls.find((x) => x.state === 'ringing');
  if (c && forMe(c)) onCall(c);
}
