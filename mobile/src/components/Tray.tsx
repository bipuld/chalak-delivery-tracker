import { ActivityIndicator, Image, Pressable, ScrollView, View } from 'react-native';

import { useT } from '@/lib/i18n';
import type { Picked } from '@/lib/photo';
import { useColors } from '@/lib/theme';
import { Icon, Text } from './ui';

const SIDE = 84;

/** What was chosen and waits to be sent, each with a cross to leave it out. */
export function Tray({ list, waiting, full, onDrop }: { list: Picked[]; waiting: boolean; full: boolean; onDrop: (i: number) => void }) {
  const tr = useT();
  const color = useColors();
  return (
    <View style={{ backgroundColor: color.card, paddingTop: 12, gap: 8 }}>
      <Text size="small" weight={600} tint={color.soft} style={{ paddingHorizontal: 16 }} accessibilityLiveRegion="polite">{waiting ? tr('chat.preparing') : tr(full ? 'chat.chosenFull' : 'chat.chosen', { n: list.length })}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingHorizontal: 16, paddingTop: 6, paddingBottom: 4 }}>
        {list.map((p, i) => (
          <View key={p.uri}>
            <View style={{ width: p.kind === 'file' ? 150 : SIDE, height: SIDE, borderRadius: 16, overflow: 'hidden', backgroundColor: color.press, alignItems: 'center', justifyContent: 'center', padding: p.kind === 'file' ? 10 : 0, gap: 4 }}>
              {p.kind === 'photo' ? <Image source={{ uri: p.uri }} style={{ width: SIDE, height: SIDE }} accessibilityIgnoresInvertColors />
                : <>
                  <Icon name={p.kind === 'video' ? 'play-circle' : 'file-document-outline'} size={30} />
                  <Text size="small" weight={600} numberOfLines={1}>{p.kind === 'file' ? p.name : !p.seconds ? '' : `${Math.floor(p.seconds / 60)}:${String(p.seconds % 60).padStart(2, '0')}`}</Text>
                </>}
            </View>
            <Pressable
              accessibilityRole="button" accessibilityLabel={tr('chat.leaveOut', { n: i + 1 })} hitSlop={10} onPress={() => onDrop(i)}
              style={{ position: 'absolute', top: -6, right: -6, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: color.sign, borderWidth: 2, borderColor: color.card }}
            >
              <Icon name="close" size={15} tint={color.onSign} />
            </Pressable>
          </View>
        ))}
        {waiting && <View style={{ width: SIDE, height: SIDE, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: color.press }}><ActivityIndicator color={color.text} /></View>}
      </ScrollView>
    </View>
  );
}
