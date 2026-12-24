import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Linking, Platform } from 'react-native';
import { create } from 'zustand';

import { api } from './api';

/** The number of this build. Only apps built by GitHub have one, and only they are updated this way. */
export const BUILD = Number(process.env.EXPO_PUBLIC_BUILD) || 0;
export const canUpdate = Platform.OS === 'android' && !__DEV__ && BUILD > 0;
const DAY = 24 * 3600 * 1000;
const EVERY = 3600 * 1000;

interface Newest { build: number; url: string }
/** `found` is a newer version, `show` whether to say so now. */
export const useUpdate = create<{ found: Newest | null; show: boolean }>(() => ({ found: null, show: false }));
let asked = 0;

/** True when there is a newer version. `now` asks even if it was asked a moment ago, or put off. */
export async function checkUpdate(now = false) {
  if (!canUpdate || (!now && Date.now() - asked < EVERY)) return !!useUpdate.getState().found;
  const newest = await api<Newest>('/api/app/', { auth: false });
  asked = Date.now();
  if (newest.build <= BUILD || !newest.url.startsWith('https://')) {
    useUpdate.setState({ found: null, show: false });
    return false;
  }
  const [build, at] = ((await AsyncStorage.getItem('update-later').catch(() => null)) ?? '0:0').split(':').map(Number);
  useUpdate.setState({ found: newest, show: now || build !== newest.build || Date.now() - at > DAY });
  return true;
}
/** The browser downloads it, and Android asks before it installs. */
export function getUpdate() {
  const { found } = useUpdate.getState();
  if (found) void Linking.openURL(found.url).catch(() => undefined);
}
export function later() {
  const { found } = useUpdate.getState();
  useUpdate.setState({ show: false });
  if (found) void AsyncStorage.setItem('update-later', `${found.build}:${Date.now()}`).catch(() => undefined);
}
/** At the start, and whenever the app is opened again. */
export function watchUpdates() {
  if (!canUpdate) return () => undefined;
  const look = () => void checkUpdate().catch(() => undefined);
  const timer = setTimeout(look, 4000);
  const sub = AppState.addEventListener('change', (s) => s === 'active' && look());
  return () => {
    clearTimeout(timer);
    sub.remove();
  };
}
