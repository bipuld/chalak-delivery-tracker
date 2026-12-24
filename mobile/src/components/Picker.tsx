import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { useT } from '@/lib/i18n';
import { useColors } from '@/lib/theme';
import { Field, Icon, Text } from './ui';

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** One of many: opens a list that can be searched. */
export function Picker({ label, value, options, hint, onChange }: { label: string; value: string; options: { value: string; label: string }[]; hint?: string; onChange: (value: string) => void }) {
  const tr = useT();
  const color = useColors();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const shown = useMemo(() => options.filter((o) => plain(o.label).includes(plain(typed.trim()))).slice(0, 60), [options, typed]);
  const now = options.find((o) => o.value === value)?.label ?? value;
  return (
    <View style={{ gap: 6 }}>
      <Text size="small" weight={600}>{label}</Text>
      <Pressable
        accessibilityRole="button" accessibilityLabel={`${label}: ${now}`} accessibilityState={{ expanded: open }} onPress={() => { setOpen(!open); setTyped(''); }}
        style={{ flexDirection: 'row', alignItems: 'center', minHeight: 54, borderRadius: 20, paddingHorizontal: 18, backgroundColor: color.card, borderWidth: 1, borderColor: color.line }}
      >
        <Text style={{ flex: 1 }} numberOfLines={1}>{now}</Text>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} tint={color.soft} />
      </Pressable>
      {open && (
        <View style={{ backgroundColor: color.card, borderRadius: 24, padding: 10, gap: 8 }}>
          {options.length > 8 && <Field bare autoFocus label={tr('pick.search')} accessibilityLabel={tr('pick.search')} placeholder={tr('pick.search')} value={typed} onChangeText={setTyped} autoCorrect={false} />}
          <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{ maxHeight: 260 }}>
            {shown.map((o) => (
              <Pressable
                key={o.value} accessibilityRole="button" accessibilityState={{ selected: o.value === value }} onPress={() => { setOpen(false); if (o.value !== value) onChange(o.value); }}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', minHeight: 46, paddingHorizontal: 12, borderRadius: 14, backgroundColor: pressed || o.value === value ? color.press : undefined })}
              >
                <Text weight={o.value === value ? 700 : 400} style={{ flex: 1 }}>{o.label}</Text>
                {o.value === value && <Icon name="check" />}
              </Pressable>
            ))}
            {!shown.length && <Text tint={color.soft} style={{ padding: 12 }}>{tr('map.nothing')}</Text>}
          </ScrollView>
        </View>
      )}
      {!!hint && <Text size="small" tint={color.soft}>{hint}</Text>}
    </View>
  );
}
