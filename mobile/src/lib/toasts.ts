import { AppState, Platform } from 'react-native';
import { create } from 'zustand';

import { play } from './sounds';

export interface Toast { id: number; title: string; body: string; go?: () => void }
let next = 1;
export const useToasts = create<{ list: Toast[] }>(() => ({ list: [] }));
export const dismiss = (id: number) => useToasts.setState((s) => ({ list: s.list.filter((x) => x.id !== id) }));

/** A card at the top of the app with a sound. In a hidden browser tab, a system notification instead. */
export function toast(title: string, body: string, go?: () => void) {
  if (Platform.OS === 'web' && document.hidden) {
    if (globalThis.Notification?.permission === 'granted') {
      const n = new Notification(title, { body, icon: '/favicon.ico' });
      n.onclick = () => {
        window.focus();
        go?.();
        n.close();
      };
    }
  } else if (AppState.currentState === 'background') return; // the phone's own push is showing
  const id = next++;
  useToasts.setState((s) => ({ list: [...s.list.slice(-2), { id, title, body, go }] }));
  setTimeout(() => dismiss(id), 6000);
  play('notice');
}

export const canAskBrowser = () => Platform.OS === 'web' && !!globalThis.Notification && Notification.permission === 'default';
export const askBrowser = () => Notification.requestPermission();
