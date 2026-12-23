import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { digits, money, when } from '@/lib/i18n';
import type { Delivery } from '@/lib/types';
import { StatusTag, Text, color } from './ui';

export function DeliveryRow({ d, forDriver = false }: { d: Delivery; forDriver?: boolean }) {
  const cash = Number(d.cod_amount) > 0;
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/delivery/[id]', params: { id: String(d.id) } })}
      accessibilityRole="button"
      style={({ pressed }) => ({
        backgroundColor: pressed ? '#EDF0F2' : color.white, paddingHorizontal: 20, paddingVertical: 14, gap: 4,
        borderBottomWidth: 1, borderColor: color.line,
      })}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
        <StatusTag status={d.status} />
        <Text size="small" tint={color.soft}>#{digits(String(d.id))}</Text>
      </View>
      {/* A driver looks for the place first, a dispatcher for the person. */}
      <Text size="big" weight={600}>{forDriver ? d.address : d.customer_name}</Text>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
        <Text size="small" tint={color.soft} style={{ flex: 1 }}>{forDriver ? d.customer_name : d.address}</Text>
        {cash && <Text size="small" weight={600}>{money(d.cod_amount)}</Text>}
      </View>
      {!forDriver && (d.driver_name || d.closed_at) && (
        <Text size="small" tint={color.soft}>{[d.driver_name, d.closed_at && when(d.closed_at)].filter(Boolean).join(', ')}</Text>
      )}
    </Pressable>
  );
}
