import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

function devServer() {
  // A built web app is served by the backend itself, from the same address.
  if (Platform.OS === 'web' && !__DEV__ && globalThis.location) return globalThis.location.origin;
  // The computer running Metro is also where the backend runs in development.
  const host =
    Platform.OS === 'web' ? globalThis.location?.hostname : Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host ?? 'localhost'}:8000`;
}

const FIXED = process.env.EXPO_PUBLIC_API_URL;
/** A test build has no server built in: the person types the address once, on the sign-in screen. */
export const canChooseServer = Platform.OS !== 'web' && !__DEV__ && !FIXED;
export let API_URL = (FIXED || devServer()).replace(/\/+$/, '');

export async function loadServer() {
  if (canChooseServer) API_URL = (await AsyncStorage.getItem('server')) || API_URL;
}
/** Accepts 192.168.1.5 as well as a full address. False if no Chalak server answers there. */
export async function chooseServer(typed: string) {
  let url = typed.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//.test(url)) url = /^[\d.]+(:\d+)?$/.test(url) ? `http://${url}${url.includes(':') ? '' : ':8000'}` : `https://${url}`;
  const stop = new AbortController();
  // A free cloud server sleeps when nobody uses it, and needs about a minute to wake up.
  const timer = setTimeout(() => stop.abort(), url.startsWith('https:') ? 100000 : 8000);
  const ok = await fetch(`${url}/healthz`, { signal: stop.signal }).then((r) => r.json()).then((r) => r.ok === true).catch(() => false);
  clearTimeout(timer);
  if (ok) {
    API_URL = url;
    await AsyncStorage.setItem('server', url);
  }
  return ok;
}
/** Vector maps of the whole world from OpenFreeMap: no key, free also for business. */
export const MAP_STYLE = process.env.EXPO_PUBLIC_MAP_STYLE || 'https://tiles.openfreemap.org/styles/liberty';
export const MAP_STYLE_DARK = process.env.EXPO_PUBLIC_MAP_STYLE_DARK || 'https://tiles.openfreemap.org/styles/dark';
/** Shown only when the vector map cannot be reached. */
export const TILE_URL =
  process.env.EXPO_PUBLIC_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
