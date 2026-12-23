import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { clock, day, distance, useT } from '@/lib/i18n';
import type { Trip } from '@/lib/types';
import { Text } from './ui';
import { useColors } from '@/lib/theme';

export function TripRow({ trip, showDriver = false }: { trip: Trip; showDriver?: boolean }) {
  const color = useColors();
  const tr = useT();
  const time = trip.ended_at ? `${clock(trip.started_at)} – ${clock(trip.ended_at)}` : tr('trips.now');
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/trip/[id]', params: { id: trip.id } })}
      style={({ pressed }) => ({
        flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10,
        backgroundColor: pressed ? color.press : color.card, borderBottomWidth: 1, borderColor: color.line,
      })}
    >
      <View style={{ flex: 1 }}>
        <Text weight={600}>{showDriver ? trip.driver_name : day(trip.started_at)}</Text>
        <Text size="small" tint={color.soft}>{showDriver ? `${day(trip.started_at)}, ${time}` : `${time}, ${trip.plate}`}</Text>
      </View>
      <Text weight={600}>{distance(trip.distance_m)}</Text>
    </Pressable>
  );
}
