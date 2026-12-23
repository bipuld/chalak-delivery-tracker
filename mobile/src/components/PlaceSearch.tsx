import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { useLang, useT } from '@/lib/i18n';
import { usePlaces } from '@/lib/queries';
import { useColors } from '@/lib/theme';
import type { Place } from '@/lib/types';
import { Field, Icon, IconButton, Text, useStyles } from './ui';

/** Finds towns, municipalities, streets and shops anywhere in Nepal. */
export function PlaceSearch({ onPlace, label }: { onPlace: (p: Place) => void; label?: string }) {
  const tr = useT();
  const color = useColors();
  const styles = useStyles();
  const ne = useLang((s) => s.lang) === 'ne';
  const [text, setText] = useState('');
  const [asked, setAsked] = useState('');
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setAsked(text.trim()), 350);
    return () => clearTimeout(timer);
  }, [text]);
  const q = usePlaces(asked);
  const rows = open && asked.length >= 2 ? q.data : undefined;
  const called = (p: Place) => (ne && p.name_ne) || p.name;
  return (
    <View style={{ gap: 8 }}>
      <View>
        <Field
          label={label ?? ''} bare={!label} accessibilityLabel={tr('map.search')} placeholder={tr('map.search')} value={text} autoCorrect={false} returnKeyType="search" style={{ paddingRight: 52 }}
          onChangeText={(v) => {
            setText(v);
            setOpen(true);
          }}
        />
        {!!text && <View style={{ position: 'absolute', right: 5, bottom: 5 }}><IconButton icon="close" label={tr('map.clear')} onPress={() => setText('')} /></View>}
      </View>
      {rows && (
        <View style={[styles.card, { boxShadow: '0 8px 24px rgba(0,0,0,0.12)' }]}>
          {rows.length ? (
            rows.slice(0, 7).map((p, i) => (
              <Pressable
                key={`${p.name}${p.lat}${p.lng}`} accessibilityRole="button"
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 11, borderTopWidth: i ? 1 : 0, borderColor: color.line, backgroundColor: pressed ? color.press : undefined })}
                onPress={() => {
                  setText(called(p));
                  setOpen(false);
                  onPlace(p);
                }}
              >
                <Icon name="map-marker-outline" tint={color.soft} />
                <View style={{ flex: 1 }}>
                  <Text weight={600} numberOfLines={1}>{called(p)}</Text>
                  {!!p.area && <Text size="small" tint={color.soft} numberOfLines={1}>{p.area}</Text>}
                </View>
              </Pressable>
            ))
          ) : (
            <Text tint={color.soft} style={{ padding: 16 }}>{tr('map.nothing')}</Text>
          )}
        </View>
      )}
    </View>
  );
}
