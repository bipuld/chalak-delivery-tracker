import { useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';

import { FleetMap } from '@/components/FleetMap';
import { PlaceSearch } from '@/components/PlaceSearch';
import type { MapState } from '@/components/mapPage';
import { Avatar, Blank, Icon, IconButton, Notice, Plate, Text, vehicleIcon } from '@/components/ui';
import { usePlaceName } from '@/lib/here';
import { clock, digits, distance, useT } from '@/lib/i18n';
import { useLiveDrivers } from '@/lib/queries';
import type { LiveDriver } from '@/lib/types';
import { router } from 'expo-router';
import { useConnected } from '@/lib/live';
import { startCall } from '@/lib/calls';
import { useWide } from '@/lib/wide';
import { useColors } from '@/lib/theme';

export default function LiveMap() {
  const color = useColors();
  const tr = useT();
  const connected = useConnected();
  const wide = useWide();
  const live = useLiveDrivers(connected);
  const [chosen, setChosen] = useState<number | null>(null);
  const [fit, setFit] = useState(0);
  const [place, setPlace] = useState<MapState['view']>(null);
  const drivers = live.data;

  const choose = (id: number) => {
    setChosen(id === chosen ? null : id);
    setFit((n) => n + 1);
  };

  return (
    <View style={{ flex: 1, flexDirection: wide ? 'row-reverse' : 'column' }}>
      <View style={{ flex: 1 }}>
        <FleetMap chosen={chosen} fit={fit} view={place} onDriver={choose} />
        <View pointerEvents="box-none" style={{ position: 'absolute', top: 10, left: 12, right: 66, maxWidth: 420 }}>
          <PlaceSearch onPlace={(p) => setPlace({ lat: p.lat, lng: p.lng, zoom: p.zoom, key: `${p.lat},${p.lng},${Date.now()}` })} />
        </View>
        {!connected && !live.isPending && (
          <View style={{ position: 'absolute', bottom: 34, left: 12, right: 12 }}><Notice text={tr('map.reconnecting')} /></View>
        )}
      </View>
      <View style={[{ backgroundColor: color.card }, wide ? { width: 340 } : { maxHeight: '46%' }]}>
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
  const color = useColors();
  const tr = useT();
  const place = usePlaceName(on && d.lat != null && d.lng != null ? { lat: d.lat, lng: d.lng } : null);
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
    <View style={{ borderTopWidth: 1, borderColor: color.line, backgroundColor: on ? color.lanePale : color.card }}>
      <Pressable
        onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 10 }}
      >
        <Avatar id={d.driver} name={d.driver_name} />
        <View style={{ flex: 1 }}>
          <Text weight={600}>{d.driver_name}</Text>
          <Text size="small" tint={color.soft}>{state}</Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 2 }}>
          <Icon name={vehicleIcon[d.kind]} tint={color.text} />
          <Plate plate={d.plate} kind={d.kind} />
        </View>
      </Pressable>
      {on && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingBottom: 12 }}>
          <View style={{ flex: 1 }}>
            {!!place && <Text size="small" weight={600} numberOfLines={2}>{place}</Text>}
            <Text size="small" tint={color.soft}>{tr('map.kmToday', { km: distance(d.distance_m) })}</Text>
          </View>
          <IconButton filled icon="message-text-outline" label={tr('nav.messages')} onPress={() => router.push({ pathname: '/chat/[id]', params: { id: `office-${d.driver}` } })} />
          <IconButton filled icon="phone" label={tr('call.voice')} onPress={() => void startCall(`office-${d.driver}`, false)} />
          <IconButton filled icon="video" label={tr('call.video')} onPress={() => void startCall(`office-${d.driver}`, true)} />
        </View>
      )}
    </View>
  );
}
