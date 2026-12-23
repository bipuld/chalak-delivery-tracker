import { router } from 'expo-router';
import { useMemo } from 'react';

import { useT } from '@/lib/i18n';
import { useConnected } from '@/lib/live';
import { useDeliveries, useLiveDrivers } from '@/lib/queries';
import { Map } from './Map';
import type { Marker } from './mapPage';

/** Every driver on duty and every open stop. */
export function FleetMap({ chosen = null, fit = 0, onDriver }: { chosen?: number | null; fit?: number; onDriver?: (id: number) => void }) {
  const tr = useT();
  const drivers = useLiveDrivers(useConnected()).data;
  const deliveries = useDeliveries('open', '').data;
  const markers = useMemo<Marker[]>(() => {
    const out: Marker[] = [];
    for (const d of deliveries?.pages.flatMap((p) => p.results) ?? [])
      if (d.lat != null && d.lng != null && (chosen == null || d.driver === chosen))
        out.push({ id: `d${d.id}`, lat: d.lat, lng: d.lng, look: d.status === 'pending' ? 'faded' : 'delivery' });
    for (const d of drivers ?? [])
      if (d.lat != null && d.lng != null)
        out.push({ id: `v${d.driver}`, lat: d.lat, lng: d.lng, look: 'driver', label: d.driver_name.split(' ')[0], selected: d.driver === chosen });
    return out;
  }, [drivers, deliveries, chosen]);
  return (
    <Map
      label={tr('nav.map')} markers={markers} fitKey={`${fit}-${markers.length > 0}`}
      onMarker={(id) => {
        if (id[0] === 'd') router.push({ pathname: '/delivery/[id]', params: { id: id.slice(1) } });
        else if (onDriver) onDriver(Number(id.slice(1)));
        else router.push('/map');
      }}
    />
  );
}
