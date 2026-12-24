import { router } from 'expo-router';
import { memo } from 'react';
import { Pressable, View } from 'react-native';

import { day, digits, money, useT, when } from '@/lib/i18n';
import type { Delivery } from '@/lib/types';
import { Icon, StatusTag, Text, UrgentTag } from './ui';
import { useColors } from '@/lib/theme';

/** Something about it does not fit: the office should look. */
export function CheckTag() {
  const color = useColors();
  const tr = useT();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: color.redPale, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 }}>
      <Icon name="eye-outline" size={16} tint={color.red} />
      <Text size="small" weight={700} tint={color.red}>{tr('list.check')}</Text>
    </View>
  );
}

export const DeliveryRow = memo(function DeliveryRow({ d, forDriver = false }: { d: Delivery; forDriver?: boolean }) {
  const color = useColors();
  const cash = Number(d.cod_amount) > 0;
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/delivery/[id]', params: { id: String(d.id) } })}
      accessibilityRole="button"
      style={({ pressed }) => ({
        backgroundColor: color.card, padding: 18, gap: 6, marginHorizontal: 16, marginBottom: 10, borderRadius: 26,
        transform: [{ scale: pressed ? 0.98 : 1 }],
      })}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <StatusTag status={d.status} />
          {d.urgent && !d.closed_at && <UrgentTag />}
          {d.to_check && <CheckTag />}
        </View>
        <Text size="small" tint={color.soft}>#{digits(String(d.id))}</Text>
      </View>
      {/* A driver looks for the place first, a dispatcher for the person. */}
      <Text size="big" weight={700}>{forDriver ? d.address : d.customer_name}</Text>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
        <Text size="small" tint={color.soft} style={{ flex: 1 }}>{forDriver ? d.customer_name : d.address}</Text>
        {cash && <Text size="small" weight={600}>{money(d.cod_amount)}</Text>}
      </View>
      {!forDriver && (d.driver_name || d.closed_at) && (
        <Text size="small" tint={color.soft}>{[d.driver_name, d.closed_at && when(d.closed_at)].filter(Boolean).join(', ')}</Text>
      )}
      {d.scheduled_for && !d.closed_at && <Text size="small" weight={600}>{day(`${d.scheduled_for}T12:00:00`)}</Text>}
    </Pressable>
  );
});

const columns = { number: 70, customer: 3, status: 1.6, driver: 1.6, cash: 1, when: 1.3 };

/** The same facts as a table, where there is room for one. */
export function DeliveryTableHead() {
  const color = useColors();
  const tr = useT();
  const head = (text: string, flex: number) => <Text size="small" weight={600} tint={color.soft} style={{ flex }}>{text}</Text>;
  return (
    <View style={{ flexDirection: 'row', gap: 16, paddingHorizontal: 20, paddingVertical: 10, borderBottomWidth: 1, borderColor: color.line }}>
      <Text size="small" weight={600} tint={color.soft} style={{ width: columns.number }}>#</Text>
      {head(tr('table.customer'), columns.customer)}
      {head(tr('table.status'), columns.status)}
      {head(tr('table.driver'), columns.driver)}
      {head(tr('table.cash'), columns.cash)}
      {head(tr('table.when'), columns.when)}
      <View style={{ width: 22 }} />
    </View>
  );
}

export function DeliveryTableRow({ d }: { d: Delivery }) {
  const color = useColors();
  const cash = Number(d.cod_amount) > 0;
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/delivery/[id]', params: { id: String(d.id) } })} accessibilityRole="button"
      style={(s) => ({
        flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: 1, borderColor: color.line,
        backgroundColor: s.pressed || (s as { hovered?: boolean }).hovered ? color.press : color.card,
      })}
    >
      <Text tint={color.soft} style={{ width: columns.number }}>{digits(String(d.id))}</Text>
      <View style={{ flex: columns.customer }}>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <Text weight={600} numberOfLines={1} style={{ flexShrink: 1 }}>{d.customer_name}</Text>
          {d.urgent && !d.closed_at && <UrgentTag />}
          {d.to_check && <CheckTag />}
        </View>
        <Text size="small" tint={color.soft} numberOfLines={1}>{d.address}</Text>
      </View>
      <View style={{ flex: columns.status }}><StatusTag status={d.status} /></View>
      <Text style={{ flex: columns.driver }} numberOfLines={1}>{d.driver_name ?? ''}</Text>
      <Text style={{ flex: columns.cash }}>{cash ? money(d.cod_amount) : ''}</Text>
      <Text size="small" style={{ flex: columns.when }}>
        {d.closed_at ? when(d.closed_at) : d.scheduled_for ? day(`${d.scheduled_for}T12:00:00`) : ''}
      </Text>
      <Icon name="chevron-right" tint={color.soft} />
    </Pressable>
  );
}
