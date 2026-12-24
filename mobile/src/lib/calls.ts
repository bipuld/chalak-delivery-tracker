import { AppState, Platform } from 'react-native';
import { create } from 'zustand';

import { ApiError, api, currentUser } from './api';
import { t } from './i18n';
import { hideCallNotice, showOnPhone } from './push';
import { cache } from './queries';
import { rich } from './rich';
import { inbox } from './link';
import { pathOf } from './notices';
import { startRing, stopRing } from './sounds';
import { toast } from './toasts';
import { API_URL } from './config';
import { hideOutside, showOutside } from './webPush';
import type { Call, CallSetup, Person } from './types';

/** `small`: the call goes on in a little window while the person uses the rest of the app. `inside`: this person takes part, not only hears it ring. `setup` is there once the page may connect. */
export const useCall = create<{ call: Call | null; setup: CallSetup | null; inside: boolean; small: boolean }>(() => ({ call: null, setup: null, inside: false, small: false }));
/** The call for everyone that runs now, so people can still join it. */
export const useGroupCall = create<{ call: Call | null }>(() => ({ call: null }));
const RING_MS = 45000;
let timer: ReturnType<typeof setTimeout> | undefined;

const now = () => useCall.getState().call;
function clear() {
  clearTimeout(timer);
  stopRing();
  const id = now()?.id;
  if (id) {
    hideCallNotice(id);
    hideOutside(`call-${id}`);
  }
  useCall.setState({ call: null, setup: null, inside: false, small: false });
  void cache.invalidateQueries({ queryKey: ['calls'] });
}
/** Another dispatcher calling a driver is not a call for this dispatcher. */
const fromDriver = (c: Call) => c.chat === `office-${c.caller}`;
const forMe = (c: Call) => {
  const me = currentUser();
  return !!me && c.caller !== me.id && !(me.role === 'dispatcher' && c.chat.startsWith('office-') && !fromDriver(c));
};

/** Every change of a call arrives here, from the live link or from our own requests. */
export function onCall(c: Call) {
  const me = currentUser()?.id;
  const current = now();
  if (c.group) return onGroupCall(c);
  if (c.state === 'ringing') {
    if (current || (c.caller !== me && !forMe(c))) return;
    useCall.setState({ call: c, setup: null, inside: false, small: false });
    if (c.caller !== me) ringOnPhone(c);
    if (c.caller === me || !away()) startRing(c.caller !== me);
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
    return enter(c);
  }
  clear();
  if (c.caller === me && c.state === 'declined') toast(t('call.declined'), c.name);
  if (c.caller === me && c.state === 'missed') toast(t('call.noAnswer'), c.name);
}

/** The rich notification rings by itself. */
const away = () => rich.possible && AppState.currentState !== 'active';

/** With the app in the background, the call rings as a notification with its own buttons. */
function ringOnPhone(c: Call) {
  if (Platform.OS !== 'web' && AppState.currentState === 'active') return;
  const photo = cache.getQueryData<Person[]>(['people'])?.find((p) => p.id === c.caller)?.photo;
  if (Platform.OS === 'web') {
    if (document.hidden) showOutside({ title: c.group ? t('call.group') : c.name, body: t('call.incomingShort', { kind: t(c.video ? 'call.video' : 'call.voice') }), photo, call: c.id, url: pathOf(inbox()) });
    return;
  }
  showOnPhone({ photo: photo ? API_URL + photo : undefined, title: c.group ? t('call.group') : c.name, body: t('call.incomingShort', { kind: t(c.video ? 'call.video' : 'call.voice') }), data: { call: c.id } });
}

function enter(c: Call) {
  hideCallNotice(c.id);
  clearTimeout(timer);
  stopRing();
  useCall.setState({ call: c, inside: true });
  api<CallSetup>(`/api/calls/${c.id}/setup/`, { method: 'POST' })
    .then((setup) => now()?.id === c.id && useCall.setState({ setup }))
    .catch(() => void hangUp());
}

/** A call for everyone runs from its first moment. It rings for the others, who can join until it ends. */
function onGroupCall(c: Call) {
  const me = currentUser()?.id;
  const running = c.state === 'active' && c.members.length > 0;
  const current = now();
  useGroupCall.setState({ call: running ? c : null });
  if (current?.id === c.id) {
    if (!running) return clear();
    if (!useCall.getState().inside && c.members.includes(me!)) return clear(); // answered on another device
    return useCall.setState({ call: c });
  }
  if (!running) return void cache.invalidateQueries({ queryKey: ['calls'] });
  if (current || c.members.includes(me!) || c.age * 1000 > RING_MS || heard.has(c.id)) return;
  heard.add(c.id);
  useCall.setState({ call: c, setup: null, inside: false, small: false });
  ringOnPhone(c);
  if (!away()) startRing(true);
  clearTimeout(timer);
  timer = setTimeout(() => now()?.id === c.id && !useCall.getState().inside && clear(), RING_MS);
}
const heard = new Set<string>();

export async function startCall(chat: string, video: boolean) {
  if (now()) return;
  try {
    const c = await api<Call>('/api/calls/', { method: 'POST', body: { chat, video } });
    if (c.group) enter(c);
    onCall(c);
  } catch (e) {
    toast(t('call.cannot'), e instanceof ApiError && e.status === 409 ? t(e.field('code') === 'full' ? 'call.full' : chat === 'team' ? 'call.youBusy' : 'call.busy') : t('error.offline'));
  }
}
export async function answer() {
  const c = now();
  if (!c) return;
  stopRing();
  try {
    const joined = await api<Call>(`/api/calls/${c.id}/answer/`, { method: 'POST' });
    if (c.group) enter(joined);
    onCall(joined);
  } catch (e) {
    clear();
    toast(t(e instanceof ApiError && e.field('code') === 'full' ? 'call.full' : 'call.over'), c.name);
  }
}
export async function decline() {
  const c = now();
  clear();
  if (c && !c.group) await api(`/api/calls/${c.id}/decline/`, { method: 'POST' }).catch(() => undefined);
}
export async function hangUp() {
  const c = now();
  clear();
  if (c) await api(`/api/calls/${c.id}/end/`, { method: 'POST' }).catch(() => undefined);
}
/** From the buttons of a notification, which may be older than the call. */
export async function answerFrom(id: string) {
  if (now()?.id !== id) await checkRinging();
  if (now()?.id === id) await answer();
}
export async function declineFrom(id: string) {
  hideCallNotice(id);
  if (now()?.id === id) await decline();
  else await api(`/api/calls/${id}/decline/`, { method: 'POST' }).catch(() => undefined);
}
/** The same person joined on another device, which goes on with the call. */
export const moved = () => clear();
/** A fresh ticket, for a call page that lost its connection to the server. */
export const newTicket = async (id: string) => (await api<CallSetup>(`/api/calls/${id}/setup/`, { method: 'POST' })).ticket;
/** For an app that was opened by the notification while it still rings. */
export async function checkRinging() {
  const calls = await api<Call[]>('/api/calls/').catch(() => []);
  const c = calls.find((x) => x.state === 'ringing');
  if (c && forMe(c)) onCall(c);
  const group = calls.find((x) => x.group && x.state === 'active');
  if (group) onCall(group);
  else useGroupCall.setState({ call: null });
}
