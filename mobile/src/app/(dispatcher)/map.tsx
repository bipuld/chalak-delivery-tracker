import { useMemo, useState } from 'react';
import { FlatList, Linking, Pressable, View } from 'react-native';

import { Map } from '@/components/Map';
import type { Marker } from '@/components/mapPage';
import { Blank, Button, Notice, Plate, Text, color } from '@/components/ui';
import { clock, digits, distance, useT } from '@/lib/i18n';
import { useDeliveries, useLiveDrivers } from '@/lib/queries';
import type { LiveDriver } from '@/lib/types';
import { router } from 'expo-router';
import { useConnected } from '@/lib/live';
import { useWide } from '@/lib/wide';

export default function LiveMap() {
  const tr = useT();
  const connected = useConnected();
  const wide = useWide();
  const live = useLiveDrivers(connected);
  const open = useDeliveries('open', '');
  const [chosen, setChosen] = useState<number | null>(null);
  const [fit, setFit] = useState(0);
  const drivers = live.data;
  const deliveries = open.data;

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

  const choose = (id: number) => {
    setChosen(id === chosen ? null : id);
    setFit((n) => n + 1);
  };

  return (
    <View style={{ flex: 1, flexDirection: wide ? 'row-reverse' : 'column' }}>
      <View style={{ flex: 1 }}>
        <Map
          label={tr('nav.map')} markers={markers}
          fitKey={`${fit}-${markers.length > 0}`}
          onMarker={(id) =>
            id[0] === 'v' ? choose(Number(id.slice(1))) : router.push({ pathname: '/delivery/[id]', params: { id: id.slice(1) } })
          }
        />
        {!connected && !live.isPending && (
          <View style={{ position: 'absolute', top: 10, left: 12, right: 12 }}><Notice text={tr('map.reconnecting')} /></View>
        )}
      </View>
      <View style={[{ backgroundColor: color.white }, wide ? { width: 340 } : { maxHeight: '46%' }]}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, minHeight: 52 }}>
          <Text size="big" weight={600}>{tr('map.onDuty', { n: drivers?.length ?? 0 })}</Text>
          {chosen != null && (
            <Pressable onPress={() => choose(chosen)} accessibilityRole="button" hitSlop={12}>
              <Text weight={600} style={{ textDecorationLine: 'underline' }}>{tr('map.all')}</Text>
            </Pressable>
          )}
        </View>
        <FlatList
          data={drivers ?? []} keyExtractor={(d) => String(d.driver)}
          renderItem={({ item }) => <DriverRow d={item} on={item.driver === chosen} onPress={() => choose(item.driver)} />}
          ListEmptyComponent={<Blank loading={live.isPending} error={live.error} onRetry={live.refetch} text={tr('map.nobody')} />}
        />
      </View>
    </View>
  );
}

function DriverRow({ d, on, onPress }: { d: LiveDriver; on: boolean; onPress: () => void }) {
  const tr = useT();
  const speed = Math.round((d.speed ?? 0) * 3.6);
  const fresh = d.at && Date.now() - Date.parse(d.at) < 120000;
  const state = !d.at
    ? tr('map.waiting')
    : !fresh
      ? tr('map.seen', { time: clock(d.at) })
      : speed < 3
        ? tr('map.stopped')
        : `${digits(String(speed))} km/h`;
  return (
    <View style={{ borderTopWidth: 1, borderColor: color.line, backgroundColor: on ? color.goldPale : color.white }}>
      <Pressable
        onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 10 }}
      >
        <View style={{ flex: 1 }}>
          <Text weight={600}>{d.driver_name}</Text>
          <Text size="small" tint={color.soft}>{state}</Text>
        </View>
        <Plate plate={d.plate} kind={d.kind} />
      </Pressable>
      {on && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingBottom: 12 }}>
          <Text size="small" style={{ flex: 1 }}>{tr('map.kmToday', { km: distance(d.distance_m) })}</Text>
          <Button kind="plain" icon="phone" label={tr('map.call')} onPress={() => void Linking.openURL(`tel:${d.phone}`)} style={{ minHeight: 44 }} />
        </View>
      )}
    </View>
  );
}
