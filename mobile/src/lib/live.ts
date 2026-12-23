import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { api, currentUser } from './api';
import { checkRinging, onCall } from './calls';
import { open as openChat, place } from './chat';
import { API_URL } from './config';
import { t } from './i18n';
import { toast } from './toasts';
import type { Call, ChatMessage, LiveDriver } from './types';

type Message =
  | { type: 'location'; driver: number; lat: number; lng: number; speed: number | null; at: string; distance_m: number }
  | { type: 'trip'; driver: number; active: boolean }
  | { type: 'delivery'; id: number }
  | { type: 'notice'; kind: string; title: string; body: string; delivery: number | null }
  | { type: 'message'; message: ChatMessage; thread_name: string }
  | { type: 'call'; call: Call };

const useLink = create<{ connected: boolean }>(() => ({ connected: false }));
const setConnected = (connected: boolean) => useLink.setState({ connected });
export const useConnected = () => useLink((s) => s.connected);

/** Keeps this app up to date while someone is signed in: once, at the top of the app. */
export function useLive(signedIn: boolean) {
  const cache = useQueryClient();

  useEffect(() => {
    if (!signedIn) return;
    let socket: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let wait = 1000;
    let attempt = 0;
    let open = true;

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
          void cache.invalidateQueries(); // catch up on what was missed
          void checkRinging();
        };
        ws.onmessage = (e) => handle(JSON.parse(e.data));
        ws.onclose = () => {
          if (socket !== ws) return;
          setConnected(false);
          retry();
        };
      } catch {
        if (mine === attempt) retry();
      }
    }

    function handle(m: Message) {
      if (m.type === 'call') return onCall(m.call);
      if (m.type === 'message') return onMessage(m.message, m.thread_name);
      if (m.type === 'notice') return onNotice(m);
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
      const me = currentUser();
      place(message);
      void cache.invalidateQueries({ queryKey: ['threads'] });
      if (message.sender === me?.id || openChat.driver === message.driver) return;
      toast(me?.role === 'driver' ? message.sender_name : name, message.text || t(message.media === 'video' ? 'chat.video' : 'chat.photo'), () =>
        me?.role === 'driver' ? router.push('/messages') : router.push({ pathname: '/chat/[id]', params: { id: String(message.driver) } }),
      );
    }

    function onNotice(n: Extract<Message, { type: 'notice' }>) {
      for (const key of ['notices', 'mine', 'deliveries', 'delivery', 'drivers', 'identity', 'calls']) void cache.invalidateQueries({ queryKey: [key] });
      toast(n.title, n.body, () => {
        if (n.delivery) router.push({ pathname: '/delivery/[id]', params: { id: String(n.delivery) } });
        else if (n.kind === 'identity_new' || n.kind === 'reset_ask') router.push('/team');
        else if (n.kind.startsWith('identity')) router.push('/identity');
        else router.push('/messages');
      });
    }

    function close() {
      attempt++;
      clearTimeout(timer);
      const ws = socket;
      socket = null;
      ws?.close();
      setConnected(false);
    }

    void connect();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') close();
      else if (s === 'active' && !socket) {
        clearTimeout(timer);
        wait = 1000;
        void connect();
      }
    });
    return () => {
      open = false;
      sub.remove();
      close();
    };
  }, [cache, signedIn]);
}
