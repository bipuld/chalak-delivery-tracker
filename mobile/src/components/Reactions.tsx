import { useEffect, useState } from 'react';
import { Animated, Platform, Pressable, View } from 'react-native';

import { useSession } from '@/lib/api';
import { digits, useT } from '@/lib/i18n';
import { usePeople } from '@/lib/queries';
import { useColors } from '@/lib/theme';
import type { Reaction } from '@/lib/types';
import { Text } from './ui';

/** The same signs as on the server. */
export const SIGNS = ['❤️', '😂', '😮', '😢', '👍', '🙏'];

/** The signs to choose from. The one this person gave is marked, and giving it again takes it back. */
export function ReactionBar({ list, onReact }: { list: Reaction[]; onReact: (sign: string) => void }) {
  const tr = useT();
  const color = useColors();
  const me = useSession((s) => s.user?.id);
  const mine = list.find((r) => r.user === me)?.sign;
  const [grow] = useState(() => new Animated.Value(0.6));
  useEffect(() => {
    Animated.spring(grow, { toValue: 1, useNativeDriver: Platform.OS !== 'web', speed: 24, bounciness: 9 }).start();
  }, [grow]);
  return (
    <Animated.View style={{ flexDirection: 'row', alignSelf: 'center', gap: 2, padding: 5, borderRadius: 30, backgroundColor: color.card, borderWidth: 1, borderColor: color.line, boxShadow: '0 6px 20px rgba(0,0,0,0.2)', transform: [{ scale: grow }] }}>
      {SIGNS.map((s) => (
        <Pressable
          key={s} accessibilityRole="button" accessibilityState={{ selected: mine === s }} accessibilityLabel={`${tr('react.with')} ${s}`} onPress={() => onReact(mine === s ? '' : s)}
          style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: mine === s ? color.lanePale : undefined, transform: [{ scale: pressed ? 1.3 : 1 }] })}
        >
          <Text style={{ fontSize: 25, lineHeight: 34 }}>{s}</Text>
        </Pressable>
      ))}
    </Animated.View>
  );
}

/** What people gave, the most common first, with their number. */
export function ReactionChips({ list, onPress }: { list: Reaction[]; onPress: () => void }) {
  const color = useColors();
  const people = usePeople().data;
  if (!list.length) return null;
  const count = SIGNS.map((s) => [s, list.filter((r) => r.sign === s).length] as const).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
  const names = list.map((r) => people?.find((p) => p.id === r.user)?.name.split(' ')[0]).filter(Boolean).join(', ');
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={`${count.map(([s, n]) => `${s} ${n}`).join(', ')}. ${names}`} onPress={onPress} hitSlop={8}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 2, borderRadius: 14, paddingHorizontal: 8, height: 27, backgroundColor: color.card, borderWidth: 2, borderColor: color.page }}
    >
      {count.slice(0, 3).map(([s]) => <Text key={s} style={{ fontSize: 14, lineHeight: 20 }}>{s}</Text>)}
      {list.length > 1 && <Text weight={700} tint={color.soft} style={{ fontSize: 12, lineHeight: 18 }}>{digits(String(list.length))}</Text>}
    </Pressable>
  );
}

/** Who gave what, in words. */
export function ReactionNames({ list, tint }: { list: Reaction[]; tint?: string }) {
  const people = usePeople().data;
  if (!list.length) return null;
  return <Text size="small" tint={tint} style={{ textAlign: 'center' }}>{list.map((r) => `${r.sign} ${people?.find((p) => p.id === r.user)?.name.split(' ')[0] ?? ''}`).join('   ')}</Text>;
}
