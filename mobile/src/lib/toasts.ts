import { AppState, Platform } from 'react-native';
import { create } from 'zustand';

import { API_URL } from './config';
import { showOnPhone, type PhoneNotice } from './push';
import { play } from './sounds';
import type { VehicleKind } from './types';

export interface Toast {
  id: number; title: string; body: string; go?: () => void;
  /** Who it is from, for the photo, and the conversation to answer in. */
  person?: number | null; chat?: string; icon?: 'message' | 'package' | 'phone' | 'shield' | 'cash' | 'road';
  /** Someone started driving: the card shows their vehicle. */
  vehicle?: VehicleKind;
  photo?: string; sender?: string; data?: PhoneNotice['data'];
}
let next = 1;
export const useToasts = create<{ list: Toast[] }>(() => ({ list: [] }));
export const dismiss = (id: number) => useToasts.setState((s) => ({ list: s.list.filter((x) => x.id !== id) }));

/** A card at the top of the app with a sound. With the app out of sight, a system notification instead. */
export function toast(title: string, body: string, go?: () => void, more: Partial<Toast> = {}) {
  if (Platform.OS === 'web' && document.hidden) {
    if (globalThis.Notification?.permission === 'granted') {
      const n = new Notification(title, { body, icon: more.photo ? API_URL + more.photo : '/favicon.ico', tag: more.chat });
      n.onclick = () => {
        window.focus();
        go?.();
        n.close();
      };
    }
  } else if (Platform.OS !== 'web' && AppState.currentState !== 'active') {
    if (more.data) showOnPhone({ title, body, data: more.data, photo: more.photo ? API_URL + more.photo : undefined, sender: more.sender, team: !!more.sender });
    return;
  }
  const id = next++;
  // A second message from the same conversation takes the place of the first.
  useToasts.setState((s) => ({ list: [...s.list.filter((x) => !more.chat || x.chat !== more.chat).slice(-2), { ...more, id, title, body, go }] }));
  play('notice');
}

export const canAskBrowser = () => Platform.OS === 'web' && !!globalThis.Notification && Notification.permission === 'default';
export const askBrowser = () => Notification.requestPermission();
