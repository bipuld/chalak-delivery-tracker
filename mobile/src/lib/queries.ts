import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import {
  QueryClient, focusManager, keepPreviousData, onlineManager, useInfiniteQuery, useQuery,
} from '@tanstack/react-query';
import { AppState, Platform } from 'react-native';

import { ApiError, api, clearSession, currentUser, refreshToken } from './api';
import { statusOps } from './outbox';
import { unregisterPush } from './push';
import { flush, queue, useSync } from './sync';
import { endDuty, useDuty } from './tracking';
import type { Delivery, Driver, LiveDriver, Notice, Page, Point, Report, Status, Trip, Vehicle } from './types';

const DAY = 24 * 3600 * 1000;

export const cache = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15000, gcTime: 7 * DAY,
      retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status >= 400 && e.status < 500),
    },
  },
});
/** Last seen data stays on the phone, so lists open without a signal. */
export const persister = createAsyncStoragePersister({ storage: AsyncStorage, key: 'cache' });

if (Platform.OS !== 'web') {
  onlineManager.setEventListener((set) => NetInfo.addEventListener((s) => set(s.isConnected !== false)));
  AppState.addEventListener('change', (s) => focusManager.setFocused(s === 'active'));
}

// --- Reading ---

export const useLiveDrivers = (connected: boolean) =>
  useQuery({
    queryKey: ['live'], queryFn: () => api<LiveDriver[]>('/api/live/'),
    refetchInterval: connected ? false : 20000, // the live link does the work when it is up
  });
export const useDrivers = (enabled = true) =>
  useQuery({ queryKey: ['drivers'], queryFn: () => api<Driver[]>('/api/drivers/'), enabled });
export const useVehicles = () =>
  useQuery({ queryKey: ['vehicles'], queryFn: () => api<Vehicle[]>('/api/vehicles/') });
export const useReport = (from: string, to: string) =>
  useQuery({
    queryKey: ['report', from, to], placeholderData: keepPreviousData,
    queryFn: () => api<Report>(`/api/reports/?from=${from}&to=${to}`),
  });
/** Whether this server can read customer messages. */
export const useAI = () =>
  useQuery({ queryKey: ['ai'], staleTime: DAY, queryFn: () => api<{ read_message: boolean }>('/api/ai/') });
export const useUnread = () =>
  useQuery({
    queryKey: ['notices', 'unread'], refetchInterval: 60000,
    queryFn: () => api<{ count: number }>('/api/notifications/unread/'),
  });
export const usePoints = (trip: string) =>
  useQuery({ queryKey: ['points', trip], queryFn: () => api<Point[]>(`/api/trips/${trip}/points/`) });
export const useTrip = (trip: string) =>
  useQuery({ queryKey: ['trips', trip], queryFn: () => api<Trip>(`/api/trips/${trip}/`) });

function usePages<T>(key: unknown[], path: string) {
  const sep = path.includes('?') ? '&' : '?';
  const q = useInfiniteQuery({
    queryKey: key, initialPageParam: 1, placeholderData: keepPreviousData,
    queryFn: ({ pageParam }) => api<Page<T>>(`${path}${sep}page=${pageParam}`),
    getNextPageParam: (last, _, page) => (last.next ? page + 1 : undefined),
  });
  return { ...q, rows: q.data?.pages.flatMap((p) => p.results) ?? [], count: q.data?.pages[0]?.count ?? 0 };
}
export const useDeliveries = (status: string, search: string) =>
  usePages<Delivery>(['deliveries', status, search], `/api/deliveries/?status=${status}&search=${encodeURIComponent(search)}`);
export const useTrips = () => usePages<Trip>(['trips'], '/api/trips/');
export const useNotices = () => usePages<Notice>(['notices', 'all'], '/api/notifications/');

// --- A driver's deliveries: the server's answer plus whatever is still waiting on the phone ---

function applyStatus(d: Delivery, status: Status, at: string): Delivery {
  return { ...d, status, closed_at: status === 'delivered' || status === 'failed' ? at : null };
}
async function withWaiting(list: Delivery[]) {
  const user = currentUser();
  if (user?.role !== 'driver') return list;
  const ops = await statusOps(user.id);
  return list.map((d) =>
    ops.reduce((x, op) => (op.data.delivery === x.id ? applyStatus(x, op.data.status as Status, op.at) : x), d),
  );
}

export const useMyDeliveries = () =>
  useQuery({
    queryKey: ['mine'], refetchInterval: 60000,
    queryFn: async () => {
      await flush();
      return withWaiting((await api<Page<Delivery>>('/api/deliveries/?status=open')).results);
    },
  });
export const useDelivery = (id: number) =>
  useQuery({
    queryKey: ['delivery', id],
    queryFn: async () => (await withWaiting([await api<Delivery>(`/api/deliveries/${id}/`)]))[0],
    // The arrival time changes while the driver moves.
    refetchInterval: (q) => (q.state.data?.status === 'on_the_way' ? 30000 : false),
    // Opens at once, and without a signal, from the list.
    placeholderData: () => cache.getQueryData<Delivery[]>(['mine'])?.find((d) => d.id === id),
  });

/** Works without a signal: shown at once, sent when possible. */
export async function markDelivery(d: Delivery, status: Status, note = '') {
  const at = new Date();
  await cache.cancelQueries({ queryKey: ['mine'] });
  await cache.cancelQueries({ queryKey: ['delivery', d.id] });
  const next = applyStatus(d, status, at.toISOString());
  cache.setQueryData<Delivery>(['delivery', d.id], next);
  cache.setQueryData<Delivery[]>(['mine'], (all) => all?.map((x) => (x.id === d.id ? next : x)));
  const here = useDuty.getState().duty?.last;
  await queue('status', { delivery: d.id, status, note, lat: here?.lat ?? null, lng: here?.lng ?? null }, at);
  void cache.invalidateQueries({ queryKey: ['mine'] });
  void cache.invalidateQueries({ queryKey: ['delivery', d.id] });
}

/** Unsent work stays on the phone and goes out when the same driver signs in again. */
export async function signOut() {
  await endDuty();
  await flush();
  await unregisterPush();
  const refresh = refreshToken();
  if (refresh)
    await api('/api/auth/logout/', { method: 'POST', body: { refresh }, auth: false }).catch(() => undefined);
  await clearSession();
}

export function forgetData() {
  cache.clear();
  void persister.removeClient();
  useSync.setState({ waiting: 0, problems: [] });
}
