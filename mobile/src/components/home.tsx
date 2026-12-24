import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { useChats } from '@/lib/chat';
import { digits, useT } from '@/lib/i18n';
import { useWeather } from '@/lib/queries';
import { degrees } from '@/lib/region';
import { useColors } from '@/lib/theme';
import type { ChatInfo } from '@/lib/types';
import { useWide } from '@/lib/wide';
import { Avatar, Count, Skeleton, Text } from './ui';

type Phase = 'morning' | 'afternoon' | 'evening' | 'night';
const phaseAt = (h: number): Phase => (h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 17 ? 'afternoon' : h >= 17 && h < 20 ? 'evening' : 'night');
/** The part of the day, kept right while the app stays open. */
export function usePhase() {
  const [phase, setPhase] = useState(() => phaseAt(new Date().getHours()));
  useEffect(() => {
    const timer = setInterval(() => setPhase(phaseAt(new Date().getHours())), 60000);
    return () => clearInterval(timer);
  }, []);
  return phase;
}

/** The weather in two words, such as "68° Clear". */
export function useSky() {
  const tr = useT();
  const w = useWeather().data?.now;
  return w ? `${digits(degrees(w.temp))} ${tr(`weather.${w.kind}`)}` : null;
}

/** The people of the company in circles: a ring when they are online, a number when they wrote. */
export function People() {
  const tr = useT();
  const color = useColors();
  const side = useWide() ? 0 : 16;
  const q = useChats();
  if (!q.data)
    return q.isPending ? (
      <View style={{ flexDirection: 'row', gap: 16, paddingHorizontal: side }}>{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} style={{ width: 66, height: 66, borderRadius: 33 }} />)}</View>
    ) : null;
  const list = [...q.data.chats].sort((a, b) => Number(b.online) - Number(a.online));
  const name = (c: ChatInfo) => (c.kind === 'team' ? tr('chat.team') : c.name);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingHorizontal: side }}>
      {list.map((c) => (
        <Pressable
          key={c.key} accessibilityRole="button" accessibilityLabel={`${tr('nav.messages')}, ${name(c)}${c.online ? `, ${tr('chat.online')}` : ''}`}
          onPress={() => router.push({ pathname: '/chat/[id]', params: { id: c.key } })}
          style={({ pressed }) => ({ width: 72, alignItems: 'center', gap: 5, transform: [{ scale: pressed ? 0.94 : 1 }] })}
        >
          <View style={{ width: 68, height: 68, borderRadius: 34, borderWidth: 3, borderColor: c.online ? color.online : color.line, alignItems: 'center', justifyContent: 'center' }}>
            <Avatar id={c.person} name={name(c)} size={56} />
            <Count n={c.unread} style={{ position: 'absolute', top: -2, right: -4 }} />
          </View>
          <Text size="small" weight={600} numberOfLines={1}>{name(c).split(' ')[0]}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}
