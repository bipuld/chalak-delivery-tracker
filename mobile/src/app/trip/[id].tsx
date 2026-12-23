import { useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';

import { Map } from '@/components/Map';
import { photoUrl } from '@/components/mapPage';
import { Blank, Plate, Text } from '@/components/ui';
import { clock, day, distance, useT } from '@/lib/i18n';
import { usePerson, usePoints, useTrip, useVehicles } from '@/lib/queries';
import { useColors } from '@/lib/theme';

export default function TripScreen() {
  const color = useColors();
  const tr = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const trip = useTrip(id).data;
  const points = usePoints(id);
  const vehicle = useVehicles().data?.find((v) => v.plate === trip?.plate);
  const photo = photoUrl(usePerson(trip?.driver)?.photo);
  const path = useMemo(
    () => (points.data ?? []).filter((p) => (p.accuracy ?? 0) <= 50).map((p): [number, number] => [p.lat, p.lng]),
    [points.data],
  );
  const last = path.at(-1);
  return (
    <View style={{ flex: 1 }}>
      {trip && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 20, backgroundColor: color.card }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text size="big" weight={600}>{trip.driver_name}</Text>
            <Text size="small" tint={color.soft}>
              {`${day(trip.started_at)}, ${clock(trip.started_at)} – ${trip.ended_at ? clock(trip.ended_at) : tr('trips.now')}`}
            </Text>
            <Plate plate={trip.plate} />
          </View>
          <Text size="title" weight={700}>{distance(trip.distance_m)}</Text>
        </View>
      )}
      {path.length && last ? (
        <Map
          controls label={tr('nav.map')} path={path} fitKey={id}
          markers={[
            { id: 'start', lat: path[0][0], lng: path[0][1], look: 'faded' },
            { id: 'end', lat: last[0], lng: last[1], look: 'driver', kind: vehicle?.kind, photo, stale: !!trip?.ended_at },
          ]}
        />
      ) : (
        <Blank loading={points.isPending} error={points.error} onRetry={points.refetch} text={tr('trips.noPoints')} />
      )}
    </View>
  );
}
