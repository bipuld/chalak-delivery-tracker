import { useQuery } from '@tanstack/react-query';
import * as Location from 'expo-location';
import { useEffect } from 'react';
import { create } from 'zustand';

import { api } from './api';
import { useLang } from './i18n';
import { useDuty } from './tracking';

export interface Here { lat: number; lng: number; at: number }
/** Where this device is. It stays on the device: only a driver on duty shares a position with the office. */
export const useHere = create<{ here: Here | null; denied: boolean; busy: boolean }>(() => ({ here: null, denied: false, busy: false }));

/** Finds the position. `ask` may show the phone's question, so only after a tap. */
export async function locate(ask: boolean): Promise<Here | null> {
  if (useHere.getState().busy) return useHere.getState().here;
  useHere.setState({ busy: true });
  try {
    const p = ask ? await Location.requestForegroundPermissionsAsync() : await Location.getForegroundPermissionsAsync();
    if (!p.granted) {
      if (ask) useHere.setState({ denied: true });
      return null;
    }
    const quick = await Location.getLastKnownPositionAsync({ maxAge: 120000 }).catch(() => null);
    const { coords } = quick ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    const here = { lat: coords.latitude, lng: coords.longitude, at: Date.now() };
    useHere.setState({ here, denied: false });
    return here;
  } catch {
    return null; // no signal indoors, or location switched off
  } finally {
    useHere.setState({ busy: false });
  }
}

/** The newest position known: from duty while a driver works, otherwise the last one asked for. */
export function useMyPlace() {
  const duty = useDuty((s) => s.duty?.last);
  const here = useHere((s) => s.here);
  useEffect(() => {
    if (!useHere.getState().here) void locate(false);
  }, []);
  return duty && (!here || duty.at > here.at) ? duty : here;
}

/** A position in words, such as "Lions Chowk, Bharatpur". Asked again only after about a hundred metres. */
export function usePlaceName(at?: { lat: number; lng: number } | null) {
  const ne = useLang((s) => s.lang) === 'ne';
  const lat = at?.lat.toFixed(3);
  const lng = at?.lng.toFixed(3);
  const q = useQuery({
    queryKey: ['place-at', lat, lng], enabled: !!at, staleTime: Infinity, gcTime: 3600000, meta: { keep: false },
    queryFn: () => api<{ name?: string; name_ne?: string; area?: string }>(`/api/places/at/?lat=${lat}&lng=${lng}`),
  });
  const p = q.data;
  return p?.name ? [(ne && p.name_ne) || p.name, p.area].filter(Boolean).join(', ') : null;
}
