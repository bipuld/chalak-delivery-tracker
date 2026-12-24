import { router } from 'expo-router';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { create } from 'zustand';

import { api, currentUser, setUser } from './api';
import { checkRinging, onCall } from './calls';
import { arrive, onReactions, onTicks, onTyping, open as openChat, patchChat } from './chat';
import { API_URL } from './config';
import { t } from './i18n';
import { inbox, setLink, signal } from './link';
import { cache, patchPerson } from './queries';
import { toast } from './toasts';
import type { Call, ChatMessage, LiveDriver, Person, Reaction, VehicleKind } from './types';

type Message =
  | { type: 'location'; driver: number; lat: number; lng: number; speed: number | null; at: string; distance_m: number }
  | { type: 'trip'; driver: number; active: boolean }
  | { type: 'delivery'; id: number }
  | { type: 'cash'; driver: number }
  | { type: 'session' }
  | { type: 'notice'; kind: string; title: string; body: string; delivery: number | null; person?: number | null; vehicle?: VehicleKind | null }
  | { type: 'message'; message: ChatMessage; name: string }
  | { type: 'ticks'; chat: string; got: number; read: number }
  | { type: 'seen'; chat: string; read: number }
  | { type: 'typing'; chat: string; name: string; user: number }
  | { type: 'reactions'; chat: string; id: number; reactions: Reaction[]; by: number; name: string; sign: string; mine: boolean; media: string }
  | { type: 'person'; person: Partial<Person> & { id: number } }
  | { type: 'presence'; user: number; role: string; online: boolean; last_seen: string | null }
  | { type: 'call'; call: Call };

const useLink = create<{ connected: boolean }>(() => ({ connected: false }));
const setConnected = (connected: boolean) => useLink.setState({ connected });
export const useConnected = () => useLink((s) => s.connected);

/** Keeps this app up to date while someone is signed in: once, at the top of the app. */
export function useLive(signedIn: boolean) {
  useEffect(() => {
    if (!signedIn) return;
    return startLive();
  }, [signedIn]);
}

let running = 0;
/** For the service that keeps the phone reachable: connects only while no screen of the app does. */
export function standIn() {
  let close: (() => void) | null = null;
  const timer = setInterval(() => {
    const alone = !!currentUser() && running === (close ? 1 : 0);
    if (alone && !close) close = startLive();
    else if (!alone && close) {
      close();
      close = null;
    }
  }, 4000);
  return () => {
    clearInterval(timer);
    close?.();
  };
}

function startLive() {
    running++;
    let socket: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let wait = 1000;
    let attempt = 0;
    let open = true;
    let left = Infinity;

    const retry = () => {
      if (!open) return;
      clearTimeout(timer);
      timer = setTimeout(connect, wait);
      wait = Math.min(wait * 2, 30000);
    };

    async function connect() {
      const mine = ++attempt;
      try {
        const { ticket } = await api<{ ticket: string }>('/api/live/ticket/', { method: 'POST' });
        if (!open || mine !== attempt) return;
        const ws = new WebSocket(`${API_URL.replace(/^http/, 'ws')}/ws/live/?ticket=${encodeURIComponent(ticket)}`);
        socket = ws;
        ws.onopen = () => {
          wait = 1000;
          setConnected(true);
          setLink(ws);
          void cache.invalidateQueries(); // catch up on what was missed
          void checkRinging();
        };
        ws.onmessage = (e) => handle(JSON.parse(e.data));
        ws.onclose = () => {
          if (socket !== ws) return;
          setLink(null);
          setConnected(false);
          retry();
        };
      } catch {
        if (mine === attempt) retry();
      }
    }

    function handle(m: Message) {
      if (m.type === 'call') return onCall(m.call);
      if (m.type === 'message') return onMessage(m.message, m.name);
      if (m.type === 'ticks') return onTicks(m.chat, m.got, m.read);
      if (m.type === 'seen') return patchChat(m.chat, { unread: 0 });
      if (m.type === 'typing') return onTyping(m.chat, { id: m.user, name: m.name });
      if (m.type === 'reactions') return onReaction(m);
      if (m.type === 'person') return onPerson(m.person);
      if (m.type === 'presence') return onPresence(m);
      if (m.type === 'notice') return onNotice(m);
      if (m.type === 'session') return void api('/api/me/').catch(() => undefined); // an older device finds out that it is signed out
      if (m.type === 'location') {
        const known = cache.getQueryData<LiveDriver[]>(['live'])?.some((d) => d.driver === m.driver);
        if (!known) return void cache.invalidateQueries({ queryKey: ['live'] });
        cache.setQueryData<LiveDriver[]>(['live'], (all) =>
          all?.map((d) =>
            d.driver === m.driver
              ? { ...d, lat: m.lat, lng: m.lng, speed: m.speed, at: m.at, distance_m: m.distance_m }
              : d,
          ),
        );
      } else if (m.type === 'cash') {
        void cache.invalidateQueries({ queryKey: ['cash'] });
        void cache.invalidateQueries({ queryKey: ['overview'] });
      } else if (m.type === 'trip') {
        void cache.invalidateQueries({ queryKey: ['live'] });
        void cache.invalidateQueries({ queryKey: ['trips'] });
        void cache.invalidateQueries({ queryKey: ['overview'] });
      } else {
        for (const key of ['deliveries', 'delivery', 'notices', 'report', 'overview', 'cash'])
          void cache.invalidateQueries({ queryKey: [key] });
      }
    }

    function onMessage(message: ChatMessage, name: string) {
      onTyping(message.chat);
      arrive(message);
      if (message.sender === currentUser()?.id || openChat.chat === message.chat) return;
      const words = message.text || t(`chat.${message.media || 'file'}`);
      const team = message.chat === 'team';
      const photo = cache.getQueryData<Person[]>(['people'])?.find((p) => p.id === message.sender)?.photo;
      toast(
        team ? t('chat.team') : currentUser()?.role === 'driver' ? message.sender_name : name, team ? `${message.sender_name}: ${words}` : words,
        () => router.navigate({ pathname: '/chat/[id]', params: { id: message.chat } }),
        { person: message.sender, chat: message.chat, icon: 'message', photo, sender: team ? message.sender_name : undefined, data: { chat: message.chat } },
      );
    }

    function onReaction(r: Extract<Message, { type: 'reactions' }>) {
      onReactions(r.chat, r.id, r.reactions);
      if (!r.mine || !r.sign || r.by === currentUser()?.id || openChat.chat === r.chat) return;
      toast(r.name, t(r.media === 'photo' ? 'react.photo' : 'react.message', { sign: r.sign }), () => router.navigate({ pathname: '/chat/[id]', params: { id: r.chat } }), { person: r.by, icon: 'message', data: { chat: r.chat } });
    }

    function onPerson(p: Partial<Person> & { id: number }) {
      const known = cache.getQueryData<Person[]>(['people'])?.some((x) => x.id === p.id);
      if (known) patchPerson(p.id, p);
      else void cache.invalidateQueries({ queryKey: ['people'] });
      const me = currentUser();
      if (me?.id === p.id) void setUser({ ...me, name: p.name ?? me.name, about: p.about, photo: p.photo });
      void cache.invalidateQueries({ queryKey: ['chats'] });
      void cache.invalidateQueries({ queryKey: ['drivers'] });
    }

    function onPresence(p: Extract<Message, { type: 'presence' }>) {
      const me = currentUser();
      if (!me || p.user === me.id) return;
      patchPerson(p.user, { online: p.online, ...(p.last_seen && { last_seen: p.last_seen }) });
      // For a driver the office is online while any dispatcher is.
      if (me.role === 'driver' && p.role === 'dispatcher') {
        if (p.online) patchChat(`office-${me.id}`, { online: true });
        else void cache.invalidateQueries({ queryKey: ['chats'] });
      } else {
        const key = p.role === me.role ? `direct-${p.user}` : `office-${p.user}`;
        patchChat(key, { online: p.online, ...(p.last_seen && { last_seen: p.last_seen }) });
      }
    }

    function onNotice(n: Extract<Message, { type: 'notice' }>) {
      for (const key of ['notices', 'overview', 'mine', 'deliveries', 'delivery', 'drivers', 'identity', 'calls', 'cash']) void cache.invalidateQueries({ queryKey: [key] });
      const road = n.kind === 'duty_on' || n.kind === 'set_off' || n.kind === 'driving' || n.kind === 'fake_gps';
      if (road) for (const key of ['live', 'overview']) void cache.invalidateQueries({ queryKey: [key] });
      toast(n.title, n.body, () => {
        if (road && n.person) router.push({ pathname: '/map', params: { driver: String(n.person) } });
        else if (n.kind.startsWith('cash')) router.push('/cash');
        else if (n.delivery) router.push({ pathname: '/delivery/[id]', params: { id: String(n.delivery) } });
        else if (n.kind === 'identity_new' || n.kind === 'reset_ask' || n.kind === 'new_device') router.push('/team');
        else if (n.kind.startsWith('identity')) router.push('/identity');
        else router.push(inbox());
      }, { person: road ? n.person : undefined, vehicle: road ? n.vehicle ?? undefined : undefined, photo: road ? cache.getQueryData<Person[]>(['people'])?.find((p) => p.id === n.person)?.photo : undefined, icon: road ? 'road' : n.kind.startsWith('cash') ? 'cash' : n.delivery ? 'package' : n.kind === 'missed_call' ? 'phone' : 'shield', data: n.delivery ? { deliveryId: n.delivery } : { screen: n.kind } });
    }

    function close() {
      attempt++;
      clearTimeout(timer);
      const ws = socket;
      socket = null;
      setLink(null);
      ws?.close();
      setConnected(false);
    }

    void connect();
    const alive = setInterval(() => signal({ type: 'hello' }), 30000);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') {
        left = Date.now();
        // Android lets the link live on for a while, so messages and calls still ring. iPhones cut it.
        if (Platform.OS !== 'android') close();
      } else if (s === 'active' && (!socket || Date.now() - left > 60000)) {
        left = Infinity;
        close(); // after a long rest the link may be dead without knowing it
        clearTimeout(timer);
        wait = 1000;
        void connect();
      }
    });
    return () => {
      running--;
      open = false;
      clearInterval(alive);
      sub.remove();
      close();
    };
}
