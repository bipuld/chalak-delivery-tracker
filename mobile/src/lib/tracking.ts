import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { create } from 'zustand';

import { currentUser, loadSession } from './api';
import { t } from './i18n';
import { queue } from './sync';
import type { Vehicle } from './types';

const TASK = 'duty-location';
const KEY = 'duty';

export interface Duty {
  trip: string; user: number; plate: string; kind: Vehicle['kind']; startedAt: string;
  distance: number; last: { lat: number; lng: number; at: number } | null;
}

/** `background`: false when positions stop once the app is closed (Expo Go and web). */
export const useDuty = create<{ duty: Duty | null; background: boolean }>(() => ({ duty: null, background: true }));

let restored: Promise<void> | null = null;
let watcher: Location.LocationSubscription | null = null;

function restore() {
  restored ??= (async () => {
    const saved = await AsyncStorage.getItem(KEY);
    if (saved) useDuty.setState({ duty: JSON.parse(saved) });
  })();
  return restored;
}

async function save(duty: Duty | null) {
  useDuty.setState({ duty });
  if (duty) await AsyncStorage.setItem(KEY, JSON.stringify(duty));
  else await AsyncStorage.removeItem(KEY);
}

export function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(h));
}

let line: Promise<void> = Promise.resolve();

/** One position at a time, in order. */
function record(locations: Location.LocationObject[]) {
  line = line
    .then(async () => {
      await loadSession();
      await restore();
      for (const { coords, timestamp } of locations) {
        const duty = useDuty.getState().duty;
        if (!duty || duty.user !== currentUser()?.id) return;
        const here = { lat: coords.latitude, lng: coords.longitude, at: timestamp };
        // Same rules as the server (backend/core/geo.py), so both show the same distance.
        let { distance, last } = duty;
        if (coords.accuracy == null || coords.accuracy <= 50) {
          const step = last ? metres(last, here) : 0;
          const seconds = last ? (here.at - last.at) / 1000 : 0;
          if (!last) last = here;
          else if (step >= 10 && seconds > 0 && step / seconds <= 55) {
            distance += step;
            last = here;
          }
        }
        await queue(
          'point',
          {
            trip: duty.trip, lat: here.lat, lng: here.lng, accuracy: coords.accuracy,
            speed: coords.speed != null && coords.speed >= 0 ? coords.speed : null,
            recorded_at: new Date(timestamp).toISOString(),
          },
          new Date(timestamp),
        );
        await save({ ...duty, distance, last });
      }
    })
    .catch(() => undefined);
  return line;
}

// Must run at startup, outside any component, so the system can wake the app for it.
if (Platform.OS !== 'web') {
  TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TASK, async ({ data, error }) => {
    if (!error && data) await record(data.locations);
  });
}

async function startUpdates() {
  const common = { accuracy: Location.Accuracy.High, distanceInterval: 15, timeInterval: 5000 };
  if (Platform.OS !== 'web') {
    try {
      await Location.startLocationUpdatesAsync(TASK, {
        ...common,
        activityType: Location.ActivityType.AutomotiveNavigation,
        pausesUpdatesAutomatically: false,
        showsBackgroundLocationIndicator: true,
        // Android shows this for as long as positions are being shared.
        foregroundService: {
          notificationTitle: t('duty.noticeTitle'),
          notificationBody: t('duty.noticeBody'),
          notificationColor: '#F0A202',
        },
      });
      useDuty.setState({ background: true });
      return;
    } catch {
      // Expo Go cannot do this: share while the app is open.
    }
  }
  useDuty.setState({ background: false });
  watcher?.remove();
  watcher = await Location.watchPositionAsync(common, (l) => void record([l]));
}

/** Stops recording but remembers the trip. Used when a session ends by itself. */
export async function stopUpdates() {
  watcher?.remove();
  watcher = null;
  if (Platform.OS === 'web') return;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(TASK)) await Location.stopLocationUpdatesAsync(TASK);
  } catch {
    // was never running
  }
}

/** Returns false if the driver did not allow location. */
export async function startDuty(vehicle: Vehicle) {
  const user = currentUser();
  if (!user) return false;
  if (!(await Location.requestForegroundPermissionsAsync()).granted) return false;
  const trip = randomUUID();
  const now = new Date();
  await save({
    trip, user: user.id, plate: vehicle.plate, kind: vehicle.kind, startedAt: now.toISOString(), distance: 0, last: null,
  });
  await queue('trip_start', { trip, vehicle: vehicle.id }, now);
  await startUpdates();
  return true;
}

export async function endDuty() {
  await restore();
  await stopUpdates();
  await line; // let the last position in before the end
  const duty = useDuty.getState().duty;
  if (!duty) return;
  await save(null);
  await queue('trip_end', { trip: duty.trip });
}

/** After a restart, carry on with a trip that was still open. */
export async function resumeDuty() {
  await restore();
  const duty = useDuty.getState().duty;
  if (!duty) return;
  if (duty.user !== currentUser()?.id) return;
  const running =
    Platform.OS !== 'web' && (await Location.hasStartedLocationUpdatesAsync(TASK).catch(() => false));
  if (!running && !watcher) await startUpdates().catch(() => undefined);
}
