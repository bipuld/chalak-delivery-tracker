import { router } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';

import { usePlaceName } from '@/lib/here';
import { clock, digits, speedText, useT } from '@/lib/i18n';
import { useConnected } from '@/lib/live';
import { useDeliveries, useLiveDrivers } from '@/lib/queries';
import { useColors } from '@/lib/theme';
import type { LiveDriver } from '@/lib/types';
import { useWide } from '@/lib/wide';
import { driving, useMinute } from './FleetMap';
import { Avatar, Skeleton, Text } from './ui';
import { Vehicle } from './Vehicle';

/** What a vehicle is doing, in words. */
export function useDoing(d: LiveDriver) {
  const tr = useT();
  const now = useMinute();
  const { moving, stale } = driving(d, now);
  if (!d.at) return { moving, stale, text: tr('live.waiting') };
  return { moving, stale, text: stale ? tr('map.seen', { time: clock(d.at) }) : moving ? speedText(d.speed ?? 0) : tr('live.parked') };
}

/** Everyone on the road, each with their vehicle in 3D. */
export function LiveCards() {
  const tr = useT();
  const color = useColors();
  const wide = useWide();
  const live = useLiveDrivers(useConnected());
  const open = useDeliveries('open', '').rows;
  if (!live.data) return live.isPending ? <View style={{ flexDirection: 'row', gap: 12, paddingHorizontal: wide ? 0 : 16 }}>{[0, 1].map((i) => <Skeleton key={i} style={{ width: 230, height: 190, borderRadius: 28 }} />)}</View> : null;
  if (!live.data.length) return <Text tint={color.soft} style={{ paddingHorizontal: wide ? 0 : 20 }}>{tr('live.none')}</Text>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingHorizontal: wide ? 0 : 16 }}>
      {live.data.map((d) => <LiveCard key={d.driver} d={d} stops={open.filter((x) => x.driver === d.driver).length} />)}
    </ScrollView>
  );
}

function LiveCard({ d, stops }: { d: LiveDriver; stops: number }) {
  const tr = useT();
  const color = useColors();
  const doing = useDoing(d);
  const place = usePlaceName(d.lat != null && d.lng != null ? { lat: d.lat, lng: d.lng } : null);
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={`${d.driver_name}, ${doing.text}`} onPress={() => router.push({ pathname: '/map', params: { driver: String(d.driver) } })}
      style={({ pressed }) => ({ width: 236, height: 204, borderRadius: 30, backgroundColor: color.card, padding: 16, overflow: 'hidden', transform: [{ scale: pressed ? 0.97 : 1 }] })}
    >
      <View aria-hidden style={{ position: 'absolute', right: -34, top: 24, width: 176, height: 176, borderRadius: 88, backgroundColor: doing.moving ? color.lanePale : color.press }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
        <Avatar id={d.driver} name={d.driver_name} size={38} />
        <View style={{ flex: 1 }}>
          <Text weight={700} numberOfLines={1} style={{ lineHeight: 21 }}>{d.driver_name}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: doing.stale ? color.edge : doing.moving ? color.online : color.amber }} />
            <Text size="small" weight={600} numberOfLines={1}>{doing.text}</Text>
          </View>
        </View>
      </View>
      <Vehicle kind={d.kind} width={166} driving={doing.moving} faded={doing.stale} style={{ alignSelf: 'flex-end', marginRight: -10, marginTop: -4 }} />
      <View style={{ position: 'absolute', left: 16, right: 16, bottom: 13 }}>
        <Text size="small" weight={600} numberOfLines={1}>{place ?? d.plate}</Text>
        <Text size="small" tint={color.soft}>{tr('live.stops', { n: digits(String(stops)) })}</Text>
      </View>
    </Pressable>
  );
}
