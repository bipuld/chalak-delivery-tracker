import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { FleetMap } from '@/components/FleetMap';
import { PlaceSearch } from '@/components/PlaceSearch';
import type { MapState } from '@/components/mapPage';
import { Avatar, Blank, IconButton, Notice, Plate, Text } from '@/components/ui';
import { useDoing } from '@/components/LiveCards';
import { Sheet } from '@/components/Sheet';
import { Vehicle } from '@/components/Vehicle';
import { usePlaceName } from '@/lib/here';
import { distance, useT } from '@/lib/i18n';
import { useLiveDrivers } from '@/lib/queries';
import type { LiveDriver } from '@/lib/types';
import { router, useLocalSearchParams } from 'expo-router';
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

  // Opened from an alert or a card, it goes straight to that driver.
  const asked = Number(useLocalSearchParams<{ driver?: string }>().driver ?? 0);
  useEffect(() => {
    if (!asked) return;
    setChosen(asked);
    setFit((n) => n + 1);
    router.setParams({ driver: undefined });
  }, [asked]);
  const [size, setSize] = useState(0);
  const [cover, setCover] = useState(0);
  const one = drivers?.find((d) => d.driver === chosen);
  const rest = drivers?.filter((d) => d !== one) ?? [];

  return (
    <View style={{ flex: 1 }} onLayout={(e) => setSize(e.nativeEvent.layout.height)}>
      <FleetMap chosen={chosen} fit={fit} view={place} room={{ top: wide ? 0 : 70, bottom: wide ? 0 : cover, left: wide ? 460 : 0 }} onDriver={choose} />
      <View pointerEvents="box-none" style={{ position: 'absolute', top: 12, left: wide ? 20 : 12, right: wide ? undefined : 66, width: wide ? 440 : undefined }}>
        <PlaceSearch onPlace={(p) => setPlace({ lat: p.lat, lng: p.lng, zoom: p.zoom, key: `${p.lat},${p.lng},${Date.now()}` })} />
        {!connected && !live.isPending && <View style={{ marginTop: 8 }}><Notice text={tr('map.reconnecting')} /></View>}
      </View>
      {size > 0 && (
        <Sheet
          height={size} top={wide ? 84 : 76} onCover={setCover}
          head={
            <View style={{ paddingHorizontal: 16, paddingBottom: 14, gap: 10 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 4 }}>
                <Text size="big" weight={800}>{tr('map.onDuty', { n: drivers?.length ?? 0 })}</Text>
                {chosen != null && (
                  <Pressable onPress={() => choose(chosen)} accessibilityRole="button" hitSlop={12}>
                    <Text weight={600} style={{ textDecorationLine: 'underline' }}>{tr('map.all')}</Text>
                  </Pressable>
                )}
              </View>
              {one ? <Chosen d={one} /> : rest[0] ? <DriverRow d={rest[0]} onPress={() => choose(rest[0].driver)} /> : <Blank loading={live.isPending} error={live.error} onRetry={live.refetch} text={tr('map.nobody')} />}
            </View>
          }
        >
          {(one ? rest : rest.slice(1)).length > 0 && (
            <View style={{ paddingHorizontal: 16, gap: 10 }}>{(one ? rest : rest.slice(1)).map((d) => <DriverRow key={d.driver} d={d} onPress={() => choose(d.driver)} />)}</View>
          )}
        </Sheet>
      )}
    </View>
  );
}

function DriverRow({ d, onPress }: { d: LiveDriver; onPress: () => void }) {
  const color = useColors();
  const doing = useDoing(d);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 14, height: 82, borderRadius: 26, overflow: 'hidden', backgroundColor: pressed ? color.press : color.card })}>
      <Avatar id={d.driver} name={d.driver_name} size={48} />
      <View style={{ flex: 1 }}>
        <Text weight={700} numberOfLines={1}>{d.driver_name}</Text>
        <Text size="small" tint={color.soft} numberOfLines={1}>{doing.text}</Text>
      </View>
      <Vehicle kind={d.kind} width={116} driving={doing.moving} faded={doing.stale} />
    </Pressable>
  );
}

/** The driver that was tapped, with everything one may want to do. */
function Chosen({ d }: { d: LiveDriver }) {
  const color = useColors();
  const tr = useT();
  const doing = useDoing(d);
  const place = usePlaceName(d.lat != null && d.lng != null ? { lat: d.lat, lng: d.lng } : null);
  return (
    <View style={{ backgroundColor: color.sign, borderRadius: 30, padding: 18, gap: 12, overflow: 'hidden' }}>
      <View aria-hidden style={{ position: 'absolute', right: -44, top: -46, width: 176, height: 176, borderRadius: 88, backgroundColor: color.lane }} />
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1, gap: 8 }}>
          <Text size="big" weight={800} tint={color.onSign} numberOfLines={1}>{d.driver_name}</Text>
          <Text weight={700} tint={color.onSign}>{doing.text}</Text>
          <Plate plate={d.plate} kind={d.kind} />
        </View>
        <Vehicle kind={d.kind} width={158} driving={doing.moving} style={{ marginRight: -14, marginVertical: -10 }} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <View style={{ flex: 1 }}>
          {!!place && <Text size="small" weight={600} tint={color.onSign} numberOfLines={2}>{place}</Text>}
          <Text size="small" tint={color.signSoft}>{tr('map.kmToday', { km: distance(d.distance_m) })}</Text>
        </View>
        <IconButton tint={color.onSign} icon="message-text-outline" label={tr('nav.messages')} onPress={() => router.push({ pathname: '/chat/[id]', params: { id: `office-${d.driver}` } })} />
        <IconButton tint={color.onSign} icon="phone" label={tr('call.voice')} onPress={() => void startCall(`office-${d.driver}`, false)} />
        <IconButton tint={color.onSign} icon="video" label={tr('call.video')} onPress={() => void startCall(`office-${d.driver}`, true)} />
      </View>
    </View>
  );
}
