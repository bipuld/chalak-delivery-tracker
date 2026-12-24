import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import {
  QueryClient, focusManager, keepPreviousData, onlineManager, useInfiniteQuery, useQuery,
} from '@tanstack/react-query';
import { AppState, Platform } from 'react-native';

import { ApiError, api, clearSession, currentUser, refreshToken, request } from './api';
import { statusOps } from './outbox';
import { unregisterPush } from './push';
import { stopWeb } from './webPush';
import { flush, queue, useSync } from './sync';
import { endDuty, useDuty, placeNow } from './tracking';
import type { Call, Cash, CashBook, Customer, Delivery, Driver, Identity, LiveDriver, MyCash, Notice, Overview, Page, Person, Place, PlanItem, Point, Report, Status, Trip, Vehicle, Way } from './types';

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

/** A signed-in request for a photo, as an address an image can show. */
async function dataUrl(path: string) {
  const blob = await (await request(path)).blob();
  return new Promise<string>((done, failed) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.onerror = () => failed(new ApiError(0));
    reader.readAsDataURL(blob);
  });
}

// --- Reading ---

export const useLiveDrivers = (connected: boolean, enabled = true) =>
  useQuery({
    queryKey: ['live'], enabled, queryFn: () => api<LiveDriver[]>('/api/live/'),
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
export const useOverview = () =>
  useQuery({ queryKey: ['overview'], refetchInterval: 60000, queryFn: () => api<Overview>('/api/overview/') });
export const useCash = () => useQuery({ queryKey: ['cash', 'office'], queryFn: () => api<Cash>('/api/cash/') });
export const useMyCash = () => useQuery({ queryKey: ['cash', 'mine'], queryFn: () => api<MyCash>('/api/cash/') });
export const useCashBook = (driver?: string) =>
  useQuery({ queryKey: ['cash', 'book', driver ?? 'me'], queryFn: () => api<CashBook>(`/api/cash/ledger/${driver ? `?driver=${driver}` : ''}`) });
export const useCustomers = (search: string) =>
  useQuery({
    queryKey: ['customers', search], enabled: search.length >= 3, meta: { keep: false },
    queryFn: () => api<Customer[]>(`/api/customers/?search=${encodeURIComponent(search)}`),
  });
export const useAuthOptions = () =>
  useQuery({ queryKey: ['options'], queryFn: () => api<{ sms_reset: boolean; email?: boolean }>('/api/auth/options/', { auth: false }) });
/** The photo needs a signed-in request, so it is fetched here and shown as a data address. */
export const usePhoto = (id: number, enabled: boolean) =>
  useQuery({
    queryKey: ['photo', id], enabled, staleTime: Infinity, gcTime: 300000, meta: { keep: false },
    queryFn: () => dataUrl(`/api/deliveries/${id}/photo/`),
  });
/** Everyone in the company: names, photos and who is online. Kept on the device and changed by the live link. */
export const usePeople = () => useQuery({ queryKey: ['people'], staleTime: 60000, queryFn: () => api<Person[]>('/api/people/') });
export const usePerson = (id?: number | null) => {
  const { data } = useQuery({ queryKey: ['people'], staleTime: 60000, enabled: !!id && !!currentUser(), queryFn: () => api<Person[]>('/api/people/') });
  return id ? data?.find((p) => p.id === id) : undefined;
};
export const patchPerson = (id: number, change: Partial<Person>) =>
  cache.setQueryData<Person[]>(['people'], (all) => all?.map((p) => (p.id === id ? { ...p, ...change } : p)));
export const usePlaces = (q: string) =>
  useQuery({
    queryKey: ['places', q], enabled: q.length >= 2, staleTime: DAY, gcTime: 600000, meta: { keep: false }, placeholderData: keepPreviousData,
    queryFn: () => api<Place[]>(`/api/places/?q=${encodeURIComponent(q)}`),
  });
export interface Weather { temp: number; kind: 'clear' | 'partly' | 'cloudy' | 'fog' | 'rain' | 'snow' | 'thunder' }
export const useWeather = () =>
  useQuery({ queryKey: ['weather'], staleTime: 1800000, refetchInterval: 1800000, queryFn: () => api<{ now: Weather | null }>('/api/weather/') });
/** The road from here to there, asked again after each hundred metres or so. */
export function useWay(from?: { lat: number; lng: number } | null, to?: { lat: number | null; lng: number | null } | null, kind?: string) {
  const ready = !!from && to?.lat != null && to.lng != null;
  const r = (n: number) => n.toFixed(3);
  return useQuery({
    queryKey: ['way', ready ? [r(from.lat), r(from.lng), r(to.lat!), r(to.lng!), kind] : null], enabled: ready, staleTime: 300000, gcTime: 600000, retry: false, meta: { keep: false }, placeholderData: keepPreviousData,
    queryFn: () => api<Way>(`/api/way/?lat=${from!.lat}&lng=${from!.lng}&to_lat=${to!.lat}&to_lng=${to!.lng}&kind=${kind ?? ''}`),
  });
}
export const usePlan = (enabled: boolean) => useQuery({ queryKey: ['plan'], enabled, staleTime: 0, gcTime: 0, meta: { keep: false }, queryFn: () => api<PlanItem[]>('/api/deliveries/plan/') });
export const useCalls = () => useQuery({ queryKey: ['calls'], queryFn: () => api<Call[]>('/api/calls/') });
export const useIdentity = (driver?: number) =>
  useQuery({ queryKey: ['identity', driver ?? 'me'], queryFn: () => api<Identity>(driver ? `/api/identity/${driver}/` : '/api/identity/') });
/** Identity photos are fetched when shown and never kept on the device. */
export const useDocument = (driver: number, kind: string, version: number, enabled = true) =>
  useQuery({ queryKey: ['document', driver, kind, version], enabled, meta: { keep: false }, gcTime: 0, queryFn: () => dataUrl(`/api/identity/${driver}/${kind}/`) });
/** Whether this server can read customer messages. */
export const useAI = (enabled = true) =>
  useQuery({ queryKey: ['ai'], staleTime: 3600000, enabled, queryFn: () => api<{ read_message: boolean; ask?: boolean; translate?: boolean }>('/api/ai/') });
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
export const useDeliveries = (status: string, search: string, driver: number | null = null) =>
  usePages<Delivery>(
    ['deliveries', status, search, driver],
    `/api/deliveries/?status=${status}&search=${encodeURIComponent(search)}&driver=${driver ?? ''}`,
  );
export const useTrips = () => usePages<Trip>(['trips'], '/api/trips/');
export const useNotices = (group: string | null = null) => usePages<Notice>(['notices', 'all', group], `/api/notifications/${group ? `?group=${group}` : ''}`);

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
export async function markDelivery(d: Delivery, status: Status, note = '', recipient = '', photo?: string | null, more?: { cash?: string; cash_note?: string; code?: string }) {
  const at = new Date();
  await cache.cancelQueries({ queryKey: ['mine'] });
  await cache.cancelQueries({ queryKey: ['delivery', d.id] });
  const next = applyStatus(d, status, at.toISOString());
  cache.setQueryData<Delivery>(['delivery', d.id], next);
  cache.setQueryData<Delivery[]>(['mine'], (all) => all?.map((x) => (x.id === d.id ? next : x)));
  const last = useDuty.getState().duty?.last;
  const here = status === 'on_the_way' ? last && { lat: last.lat, lng: last.lng } : await placeNow();
  await queue('status', { delivery: d.id, status, note, recipient, ...more, lat: null, lng: null, ...here }, at);
  if (photo) await queue('proof', { delivery: d.id, photo }, at);
  void cache.invalidateQueries({ queryKey: ['mine'] });
  void cache.invalidateQueries({ queryKey: ['cash'] });
  void cache.invalidateQueries({ queryKey: ['delivery', d.id] });
}

/** Unsent work stays on the phone and goes out when the same driver signs in again. */
export async function signOut() {
  await endDuty();
  await flush();
  await unregisterPush();
  await stopWeb();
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
