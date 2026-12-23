import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { api } from './api';
import { API_URL } from './config';
import type { LiveDriver } from './types';

type Message =
  | { type: 'location'; driver: number; lat: number; lng: number; speed: number | null; at: string; distance_m: number }
  | { type: 'trip'; driver: number; active: boolean }
  | { type: 'delivery'; id: number };

/** Whether the live link is up, for every dispatcher screen. */
export const Connected = createContext(false);
export const useConnected = () => useContext(Connected);

/** Keeps the dispatcher's screens up to date. Returns whether the live link is up. */
export function useLive() {
  const cache = useQueryClient();
  const [connected, setConnected] = useState(false);

  useEffect(() => {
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
  }, [cache]);

  return connected;
}
