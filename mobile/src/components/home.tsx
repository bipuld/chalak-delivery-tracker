import { LinearGradient } from 'expo-linear-gradient';
import { router, useIsFocused, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSession } from '@/lib/api';
import { useChats } from '@/lib/chat';
import { locate, useHere, useMyPlace, usePlaceName } from '@/lib/here';
import { digits, today, useT, type Key } from '@/lib/i18n';
import { useWeather, type Weather } from '@/lib/queries';
import { useColors, type Colors } from '@/lib/theme';
import type { ChatInfo } from '@/lib/types';
import { useWide } from '@/lib/wide';
import { HeaderButtons } from './HeaderButtons';
import { Avatar, Count, Icon, Skeleton, Text, type IconName } from './ui';

type Phase = 'morning' | 'afternoon' | 'evening' | 'night';
const skies: Record<Phase, { sky: [string, string, string]; ink: string; orb: string }> = {
  morning: { sky: ['#FFE0AE', '#FFC3A3', '#F9B4CB'], ink: '#2A1710', orb: '#FFF4D6' },
  afternoon: { sky: ['#8ED0FF', '#B9E2FF', '#E2F3FF'], ink: '#0E2233', orb: '#FFF1B8' },
  evening: { sky: ['#FFC07A', '#FF9C8C', '#D9A0EA'], ink: '#2B1022', orb: '#FFE3A6' },
  night: { sky: ['#0E1433', '#232B63', '#4A3F8F'], ink: '#FFFFFF', orb: '#F4F1DE' },
};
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

const weatherIcon: Record<Weather['kind'], [day: IconName, night: IconName]> = {
  clear: ['weather-sunny', 'weather-night'], partly: ['weather-partly-cloudy', 'weather-night-partly-cloudy'],
  cloudy: ['weather-cloudy', 'weather-cloudy'], fog: ['weather-fog', 'weather-fog'], rain: ['weather-pouring', 'weather-pouring'],
  snow: ['weather-snowy', 'weather-snowy'], thunder: ['weather-lightning-rainy', 'weather-lightning-rainy'],
};

const STARS = [[49, 6], [57, 62], [61, 22], [92, -8], [53, 118]] as const;
const CRATERS = [[62, 68, 20], [104, 92, 26], [84, 122, 13], [108, 60, 11]] as const;

/** A sky for the time of day, with a sun or a moon. */
export function Sky({ phase, children, round, low = 60, right = -24, style }: { phase: Phase; children: ReactNode; round?: number; low?: number; right?: number | `${number}%`; style?: object }) {
  const { sky, orb } = skies[phase];
  return (
    <LinearGradient colors={sky} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[{ borderRadius: round, overflow: 'hidden' }, style]}>
      <View aria-hidden pointerEvents="none" style={{ position: 'absolute', right, top: low, width: 190, height: 190 }}>
        <View style={{ position: 'absolute', width: 190, height: 190, borderRadius: 95, backgroundColor: orb, opacity: phase === 'night' ? 0.1 : 0.35 }} />
        <View style={{ position: 'absolute', left: 38, top: 38, width: 114, height: 114, borderRadius: 57, backgroundColor: orb, opacity: 0.92 }} />
        {phase === 'night' && CRATERS.map(([left, top, size]) => (
          <View key={left} style={{ position: 'absolute', left, top, width: size, height: size, borderRadius: size, backgroundColor: '#D9D3B4' }} />
        ))}
      </View>
      {phase === 'night' && STARS.map(([x, y]) => <View key={x} aria-hidden style={{ position: 'absolute', left: `${x}%`, top: low + y, width: 3, height: 3, borderRadius: 2, backgroundColor: '#FFFFFF', opacity: 0.7 }} />)}
      {children}
    </LinearGradient>
  );
}
export const inkOf = (phase: Phase) => skies[phase].ink;

/** Good morning, by name, with the day and the weather. */
export function Greeting({ children }: { children?: ReactNode }) {
  const tr = useT();
  const wide = useWide();
  const { top } = useSafeAreaInsets();
  const focused = useIsFocused();
  const phase = usePhase();
  const user = useSession((s) => s.user);
  const w = useWeather().data?.now;
  const ink = inkOf(phase);
  return (
    <Sky phase={phase} low={(wide ? 14 : top) + 46} round={wide ? 32 : undefined} style={wide ? undefined : { borderBottomLeftRadius: 34, borderBottomRightRadius: 34 }}>
      {focused && <StatusBar style={phase === 'night' ? 'light' : 'dark'} />}
      <View style={{ paddingTop: (wide ? 14 : top) + 10, paddingHorizontal: wide ? 32 : 20, paddingBottom: wide ? 32 : 22, gap: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text size="small" weight={600} tint={ink}>{today()}</Text>
          <View style={{ marginRight: -14 }}><HeaderButtons tint={ink} /></View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Pressable accessibilityRole="button" accessibilityLabel={tr('person.mine')} onPress={() => router.push({ pathname: '/person/[id]', params: { id: String(user!.id) } })} style={({ pressed }) => ({ borderRadius: 36, borderWidth: 3, borderColor: '#FFFFFF', transform: [{ scale: pressed ? 0.94 : 1 }] })}>
            <Avatar id={user?.id} name={user?.name ?? '?'} size={wide ? 76 : 60} />
          </Pressable>
          <View style={{ flex: 1 }}>
          <Text weight={600} tint={ink} style={{ fontSize: wide ? 22 : 19, lineHeight: 30 }}>{tr(phase === 'night' ? 'hello.evening' : `hello.${phase}`)}</Text>
          <Text weight={800} tint={ink} numberOfLines={1} accessibilityRole="header" style={{ fontSize: wide ? 50 : 38, lineHeight: wide ? 64 : 50, letterSpacing: -1.2 }}>{user?.name.split(' ')[0]}</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Where phase={phase} />
        {w && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', backgroundColor: phase === 'night' ? '#FFFFFF24' : '#FFFFFF8C', borderRadius: 22, paddingHorizontal: 14, paddingVertical: 8 }}>
            <Icon name={weatherIcon[w.kind][phase === 'night' ? 1 : 0]} size={22} tint={ink} />
            <Text weight={700} tint={ink}>{digits(`${w.temp}°`)}</Text>
            <Text size="small" weight={600} tint={ink}>{tr(`weather.${w.kind}`)}</Text>
          </View>
        )}
        </View>
        {children}
      </View>
    </Sky>
  );
}

/** The place where this person is now, in words. One tap finds it. */
function Where({ phase }: { phase: Phase }) {
  const tr = useT();
  const here = useMyPlace();
  const name = usePlaceName(here);
  const { busy, denied } = useHere();
  const ink = inkOf(phase);
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={name ? tr('here.at', { place: name }) : tr('here.show')} onPress={() => void locate(true)}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 7, maxWidth: '100%', backgroundColor: phase === 'night' ? '#FFFFFF24' : '#FFFFFF8C', borderRadius: 22, paddingHorizontal: 14, paddingVertical: 8, opacity: pressed ? 0.7 : 1 })}
    >
      <Icon name={here ? 'map-marker' : 'crosshairs-gps'} size={20} tint={ink} />
      <Text size="small" weight={600} tint={ink} numberOfLines={1} style={{ flexShrink: 1, lineHeight: 24 }}>{busy && !name ? tr('here.finding') : name ?? tr(denied ? 'here.allow' : here ? 'here.you' : 'here.show')}</Text>
    </Pressable>
  );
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

type TileColor = 'lilac' | 'mint' | 'sky' | 'butter' | 'rose' | 'sign' | 'lane';
export interface TileData { label: Key; value: string; icon: IconName; look: TileColor; to: Href }
const inkOn = (look: TileColor, color: Colors) => (look === 'sign' ? color.onSign : look === 'lane' ? color.onLane : color.onTile);

/** Today in numbers. On a phone they slide, on a computer they stand side by side. */
export function Tiles({ tiles }: { tiles: TileData[] | null }) {
  const tr = useT();
  const color = useColors();
  const wide = useWide();
  const size = wide ? { flex: 1, minWidth: 130, height: 148 } : { width: 148, height: 140 };
  const row = tiles
    ? tiles.map((x) => (
        <Pressable
          key={x.label} accessibilityRole="button" accessibilityLabel={`${tr(x.label)}: ${x.value}`} onPress={() => router.push(x.to)}
          style={({ pressed }) => [size, { borderRadius: 28, padding: 18, justifyContent: 'space-between', backgroundColor: color[x.look], transform: [{ scale: pressed ? 0.96 : 1 }] }]}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 6 }}>
            <Text size="small" weight={600} tint={inkOn(x.look, color)} style={{ flex: 1 }}>{tr(x.label)}</Text>
            <Icon name={x.icon} size={24} tint={inkOn(x.look, color)} />
          </View>
          <Text weight={800} tint={inkOn(x.look, color)} numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: x.value.length > 6 ? 23 : 38, lineHeight: 48, letterSpacing: -1 }}>{x.value}</Text>
        </Pressable>
      ))
    : [0, 1, 2, 3, 4].map((i) => <Skeleton key={i} style={{ ...size, borderRadius: 28 }} />);
  if (wide) return <View style={{ flexDirection: 'row', gap: 14 }}>{row}</View>;
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingHorizontal: 16 }}>{row}</ScrollView>;
}
