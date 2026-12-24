import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';

import { useT } from '@/lib/i18n';
import { useConnected } from '@/lib/live';
import { useDeliveries, useLiveDrivers, usePeople } from '@/lib/queries';
import type { LiveDriver } from '@/lib/types';
import { Map } from './Map';
import { photoUrl, type MapState, type Marker } from './mapPage';

/** The time, once a minute, so old positions turn grey by themselves. */
export function useMinute() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
/** How a vehicle is drawn: its kind, moving or not, and grey when nothing was heard for two minutes. */
export const driving = (d: Pick<LiveDriver, 'kind' | 'speed' | 'at'>, now: number) => {
  const stale = !d.at || now - Date.parse(d.at) > 120000;
  return { kind: d.kind, stale, moving: !stale && (d.speed ?? 0) > 1 };
};

/** Every driver on duty and every open stop. */
export function FleetMap({ chosen = null, fit = 0, view, room, plain = false, onDriver }: { room?: MapState['room']; plain?: boolean; chosen?: number | null; fit?: number; view?: MapState['view']; onDriver?: (id: number) => void }) {
  const tr = useT();
  const drivers = useLiveDrivers(useConnected()).data;
  const deliveries = useDeliveries('open', '').data;
  const people = usePeople().data;
  const now = useMinute();
  const markers = useMemo<Marker[]>(() => {
    const out: Marker[] = [];
    for (const d of deliveries?.pages.flatMap((p) => p.results) ?? [])
      if (d.lat != null && d.lng != null && (chosen == null || d.driver === chosen))
        out.push({ id: `d${d.id}`, lat: d.lat, lng: d.lng, look: d.status === 'pending' ? 'faded' : 'delivery' });
    for (const d of drivers ?? [])
      if (d.lat != null && d.lng != null)
        out.push({ id: `v${d.driver}`, lat: d.lat, lng: d.lng, look: 'driver', label: d.driver_name.split(' ')[0], selected: d.driver === chosen, ...driving(d, now), photo: photoUrl(people?.find((p) => p.id === d.driver)?.photo) });
    return out;
  }, [drivers, deliveries, chosen, people, now]);
  return (
    <Map
      label={tr('nav.map')} markers={markers} controls={!plain} room={room} view={view} fitKey={`${fit}-${markers.length > 0}`}
      onMarker={(id) => {
        if (id[0] === 'd') router.push({ pathname: '/delivery/[id]', params: { id: id.slice(1) } });
        else if (onDriver) onDriver(Number(id.slice(1)));
        else router.push('/map');
      }}
    />
  );
}
