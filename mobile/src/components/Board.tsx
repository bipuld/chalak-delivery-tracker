import { router } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';

import { day, digits, money, useT } from '@/lib/i18n';
import { useColors } from '@/lib/theme';
import type { Delivery, Status } from '@/lib/types';
import { Avatar, Text, UrgentTag, useStyles } from './ui';

const LANES: Status[] = ['pending', 'assigned', 'on_the_way'];

/** The dispatcher's board: work moves from left to right. */
export function Board({ rows, short = false }: { rows: Delivery[]; short?: boolean }) {
  const tr = useT();
  const color = useColors();
  return (
    <View style={{ flexDirection: 'row', gap: 16, flex: short ? undefined : 1 }}>
      {LANES.map((status) => {
        const lane = rows.filter((d) => d.status === status);
        return (
          <View key={status} style={{ flex: 1, backgroundColor: color.press, borderRadius: 30, overflow: 'hidden', maxHeight: short ? 420 : undefined }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, paddingBottom: 12 }}>
              <Text size="big" weight={700}>{tr(`status.${status}`)}</Text>
              <View style={{ minWidth: 34, height: 34, borderRadius: 17, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: status === 'pending' ? color.butter : status === 'assigned' ? color.sky : color.lane }}><Text weight={800} tint={status === 'on_the_way' ? color.onLane : color.onTile}>{digits(String(lane.length))}</Text></View>
            </View>
            <ScrollView contentContainerStyle={{ gap: 10, padding: 12, paddingTop: 0 }}>{lane.map((d) => <Card key={d.id} d={d} />)}</ScrollView>
          </View>
        );
      })}
    </View>
  );
}

function Card({ d }: { d: Delivery }) {
  const color = useColors();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button" onPress={() => router.push({ pathname: '/delivery/[id]', params: { id: String(d.id) } })}
      style={(s) => [styles.card, { padding: 16, gap: 5, borderWidth: 1, borderRadius: 24, borderColor: (s as { hovered?: boolean }).hovered ? color.main : color.card, opacity: s.pressed ? 0.7 : 1 }]}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
        <Text size="small" tint={color.soft}>#{digits(String(d.id))}</Text>
        {d.urgent && <UrgentTag />}
      </View>
      <Text weight={700}>{d.customer_name}</Text>
      <Text size="small" tint={color.soft} numberOfLines={2}>{d.address}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
        {d.driver_name && <Avatar id={d.driver} name={d.driver_name} size={26} />}
        <Text size="small" numberOfLines={1} style={{ flex: 1 }}>{d.driver_name ?? (d.scheduled_for ? day(`${d.scheduled_for}T12:00:00`) : '')}</Text>
        {Number(d.cod_amount) > 0 && <Text size="small" weight={700}>{money(d.cod_amount)}</Text>}
      </View>
    </Pressable>
  );
}
