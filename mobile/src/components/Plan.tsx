import { useState } from 'react';
import { View } from 'react-native';

import { api } from '@/lib/api';
import { digits, distance, useT } from '@/lib/i18n';
import { cache } from '@/lib/queries';
import { useColors } from '@/lib/theme';
import type { PlanItem } from '@/lib/types';
import { useSave } from './Form';
import { Avatar, Button, Icon, Notice, Text, UrgentTag, errorText } from './ui';

/** Deliveries with the driver suggested for each. The dispatcher leaves out what does not fit, then agrees. */
export function PlanCard({ items, onDone }: { items: PlanItem[]; onDone?: () => void }) {
  const tr = useT();
  const color = useColors();
  const save = useSave();
  const [off, setOff] = useState<number[]>([]);
  const [result, setResult] = useState<{ done: number[]; skipped: number[] } | null>(null);
  const chosen = items.filter((i) => !off.includes(i.delivery));
  const go = () =>
    save.run(async () => {
      setResult(await api('/api/deliveries/plan/', { method: 'POST', body: { items: chosen.map((i) => ({ delivery: i.delivery, driver: i.driver })) } }));
      for (const key of ['deliveries', 'delivery', 'overview']) void cache.invalidateQueries({ queryKey: [key] });
      onDone?.();
    });
  return (
    <View style={{ gap: 12 }}>
      <View style={{ backgroundColor: color.card, borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: color.line }}>
        {items.map((i, n) => {
          const out = off.includes(i.delivery);
          return (
            <View key={i.delivery} style={{ flexDirection: 'row', alignItems: 'center', gap: 11, paddingLeft: 14, paddingRight: 6, paddingVertical: 10, borderTopWidth: n ? 1 : 0, borderColor: color.line, opacity: out ? 0.4 : 1 }}>
              <Avatar id={i.driver} name={i.driver_name} size={36} />
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', gap: 7, alignItems: 'center' }}>
                  <Text weight={700} numberOfLines={1} style={{ flexShrink: 1 }}>{i.customer_name}</Text>
                  {i.urgent && <UrgentTag />}
                </View>
                <Text size="small" tint={color.soft} numberOfLines={1}>
                  {[i.driver_name, i.extra_m != null && i.extra_m > 50 && tr('plan.adds', { km: distance(i.extra_m) }), !i.on_duty && tr('plan.off')].filter(Boolean).join(', ')}
                </Text>
              </View>
              {!result && (
                <Button kind="plain" icon={out ? 'plus' : 'check'} label="" accessibilityLabel={`${i.customer_name}, ${i.driver_name}`} selected={!out} style={{ minHeight: 40, width: 44, paddingHorizontal: 0, backgroundColor: out ? color.press : color.greenPale }} onPress={() => setOff(out ? off.filter((x) => x !== i.delivery) : [...off, i.delivery])} />
              )}
              {result && <View style={{ width: 44, alignItems: 'center' }}><Icon name={result.done.includes(i.delivery) ? 'check-circle' : 'minus-circle-outline'} tint={result.done.includes(i.delivery) ? color.green : color.soft} /></View>}
            </View>
          );
        })}
      </View>
      {!!save.error && <Notice tone="bad" text={errorText(save.error)} />}
      {result ? <Text weight={600}>{[`${tr('plan.done')}: ${digits(String(result.done.length))}`, result.skipped.length > 0 && tr('plan.skipped', { n: result.skipped.length })].filter(Boolean).join('. ')}</Text> : <Button kind="lane" icon="check-all" label={tr('plan.agree', { n: chosen.length })} busy={save.busy} disabled={!chosen.length} onPress={() => void go()} />}
    </View>
  );
}
