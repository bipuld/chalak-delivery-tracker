import { useMutation } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, FlatList, PanResponder, Platform, Pressable, ScrollView, View } from 'react-native';
import { create } from 'zustand';

import { api, setUser, useSession } from '@/lib/api';
import { clock, day, useT } from '@/lib/i18n';
import { GROUPS, hrefOf, lookOf, type Group } from '@/lib/notices';
import { cache, useNotices } from '@/lib/queries';
import { useColors } from '@/lib/theme';
import type { Notice, User } from '@/lib/types';
import { askWeb, permit } from '@/lib/webPush';
import { useWide } from '@/lib/wide';
import { Avatar, Blank, Button, Icon, IconButton, Notice as Say, Text, Toggle, confirm, errorText } from './ui';
import { useSave } from './Form';
import { Tunes } from './Tunes';
import { Vehicle } from './Vehicle';

/** The panel that the bell opens on a computer. */
export const useNoticePanel = create<{ open: boolean }>(() => ({ open: false }));
export const setNoticePanel = (open: boolean) => useNoticePanel.setState({ open });

/** Whose photo, with the sign of the news in its corner; or the sign alone. */
export function NoticeFace({ kind, person, name, size = 52, edge }: { kind?: string; person?: number | null; name: string; size?: number; edge: string }) {
  const color = useColors();
  const look = lookOf(kind);
  if (!person)
    return (
      <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: color[look.tile] as string }}>
        <Icon name={look.icon} size={size * 0.5} tint={look.tile === 'press' || look.tile === 'lanePale' ? color.text : color.onTile} />
      </View>
    );
  return (
    <View style={{ width: size, height: size }}>
      <Avatar id={person} name={name} size={size} />
      <View style={{ position: 'absolute', right: -5, bottom: -4, width: 25, height: 25, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: look.mark, borderWidth: 2.5, borderColor: edge }}>
        <Icon name={look.icon} size={12} tint="#FFFFFF" />
      </View>
    </View>
  );
}

const remove = (n: Notice) => {
  type Pages = { pages: { results: Notice[] }[] };
  cache.setQueriesData<Pages>({ queryKey: ['notices', 'all'] }, (q) => q?.pages && { ...q, pages: q.pages.map((p) => ({ ...p, results: p.results.filter((x) => x.id !== n.id) })) });
  void api(`/api/notifications/${n.id}/`, { method: 'DELETE' }).catch(() => cache.invalidateQueries({ queryKey: ['notices'] }));
};

/** One piece of news. Pushed to the left it goes; with a mouse, the cross does it. */
function Card({ n, fresh, onGo }: { n: Notice; fresh: boolean; onGo?: () => void }) {
  const tr = useT();
  const roomy = useWide() && !onGo;
  const color = useColors();
  const office = useSession((s) => s.user?.role) === 'dispatcher';
  const look = lookOf(n.kind);
  const href = hrefOf(n, office);
  const [x] = useState(() => new Animated.Value(0));
  const [over, setOver] = useState(false);
  const web = Platform.OS === 'web';
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dx < -10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderMove: (_, g) => x.setValue(Math.min(0, g.dx)),
      onPanResponderRelease: (_, g) => {
        if (g.dx < -110) Animated.timing(x, { toValue: -700, duration: 180, useNativeDriver: false }).start(() => remove(n));
        else Animated.spring(x, { toValue: 0, useNativeDriver: false }).start();
      },
      onPanResponderTerminate: () => Animated.spring(x, { toValue: 0, useNativeDriver: false }).start(),
    }),
  ).current;
  const go = () => {
    if (!href) return;
    onGo?.();
    router.push(href);
  };
  return (
    <View>
      <Animated.View aria-hidden style={{ position: 'absolute', top: 0, bottom: 0, right: 0, left: 0, borderRadius: 26, backgroundColor: '#D5312B', alignItems: 'flex-end', justifyContent: 'center', paddingRight: 26, opacity: x.interpolate({ inputRange: [-60, 0], outputRange: [1, 0], extrapolate: 'clamp' }) }}>
        <Icon name="trash-can-outline" tint="#FFFFFF" size={26} />
      </Animated.View>
      <Animated.View {...pan.panHandlers} style={{ transform: [{ translateX: x }] }}>
        <Pressable
          accessibilityRole={href ? 'button' : 'text'} onPress={go} onHoverIn={() => setOver(true)} onHoverOut={() => setOver(false)}
          accessibilityActions={[{ name: 'delete', label: tr('notice.delete') }]} onAccessibilityAction={() => remove(n)}
          style={({ pressed }) => ({ flexDirection: 'row', gap: 15, padding: 15, borderRadius: 26, backgroundColor: color.card, borderWidth: 1.5, borderColor: look.urgent && fresh ? color.red : over && href ? color.edge : color.card, transform: [{ scale: pressed && href ? 0.985 : 1 }] })}
        >
          <NoticeFace kind={n.kind} person={n.person} name={n.body || n.title} edge={color.card} />
          <View style={{ flex: 1, gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {fresh && <View accessibilityLabel={tr('notice.new')} style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: color.lane }} />}
              <Text weight={700} style={{ flex: 1 }} numberOfLines={2}>{n.title}</Text>
              <Text size="small" tint={color.soft} style={{ opacity: web && over ? 0 : 1 }}>{clock(n.created_at)}</Text>
            </View>
            {!!n.body && <Text size="small" tint={fresh ? color.text : color.soft}>{n.body}</Text>}
            {fresh && look.action && href && (
              <View style={{ alignSelf: 'flex-start', marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: look.urgent ? color.redPale : color.press, borderRadius: 17, paddingLeft: 14, paddingRight: 9, height: 34 }}>
                <Text size="small" weight={700} tint={look.urgent ? color.red : color.text}>{tr(look.action)}</Text>
                <Icon name="chevron-right" size={18} tint={look.urgent ? color.red : color.text} />
              </View>
            )}
          </View>
          {!!n.vehicle && roomy && <Vehicle kind={n.vehicle} width={104} style={{ alignSelf: 'center', marginVertical: -8, marginRight: -4 }} />}
        </Pressable>
        {web && over && (
          <Pressable accessibilityRole="button" accessibilityLabel={tr('notice.delete')} onHoverIn={() => setOver(true)} onPress={() => remove(n)} style={{ position: 'absolute', top: 10, right: 10, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: color.press }}>
            <Icon name="close" size={18} />
          </Pressable>
        )}
      </Animated.View>
    </View>
  );
}

function Pills({ value, onChange }: { value: Group | null; onChange: (g: Group | null) => void }) {
  const tr = useT();
  const color = useColors();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8 }} accessibilityRole="radiogroup">
      {[{ id: null, label: 'group.all' as const, icon: null }, ...GROUPS].map((g) => {
        const on = g.id === value;
        return (
          <Pressable key={String(g.id)} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => onChange(g.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 7, height: 40, borderRadius: 20, paddingHorizontal: 15, backgroundColor: on ? color.main : color.card }}>
            {g.icon && <Icon name={g.icon} size={18} tint={on ? color.onMain : color.soft} />}
            <Text size="small" weight={700} tint={on ? color.onMain : color.text}>{tr(g.label)}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** What may ring and pop up. The list always has everything. */
function Choices() {
  const tr = useT();
  const color = useColors();
  const save = useSave();
  const user = useSession((s) => s.user)!;
  const muted = user.muted ?? [];
  const change = (g: Group, on: boolean) => save.run(async () => setUser(await api<User>('/api/me/', { method: 'PATCH', body: { muted: on ? muted.filter((x) => x !== g) : [...muted, g] } })));
  return (
    <View style={{ backgroundColor: color.card, borderRadius: 26, padding: 18, gap: 6 }}>
      <Text size="big" weight={800}>{tr('notice.what')}</Text>
      <Text size="small" tint={color.soft}>{tr('notice.whatHint')}</Text>
      {GROUPS.filter((g) => user.role === 'dispatcher' || g.id !== 'road').map((g) => (
        <View key={g.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: color.press }}><Icon name={g.icon} size={20} /></View>
          <View style={{ flex: 1 }}>
            {g.id === 'alert' ? <View style={{ minHeight: 48, justifyContent: 'center' }}><Text>{tr(g.label)}</Text><Text size="small" tint={color.soft}>{tr('notice.always')}</Text></View>
              : <Toggle label={tr(g.label)} value={!muted.includes(g.id)} onChange={(v) => void change(g.id, v)} />}
          </View>
        </View>
      ))}
      {!!save.error && <Say tone="bad" text={errorText(save.error)} />}
    </View>
  );
}

/** Asks once for notifications of this computer or browser. */
export function AskBrowser() {
  const tr = useT();
  const color = useColors();
  const [state, setState] = useState(permit);
  if (state === 'no' || state === 'on') return null;
  return (
    <View style={{ backgroundColor: color.sign, borderRadius: 26, padding: 18, gap: 12, overflow: 'hidden' }}>
      <View aria-hidden style={{ position: 'absolute', right: -40, top: -50, width: 150, height: 150, borderRadius: 75, backgroundColor: color.lane }} />
      <View style={{ position: 'absolute', right: 26, top: 22 }}><Icon name="bell-ring" size={34} tint={color.onLane} /></View>
      <Text size="big" weight={800} tint={color.onSign} style={{ paddingRight: 90 }}>{tr('notice.pc')}</Text>
      <Text size="small" tint={color.signSoft} style={{ paddingRight: 70 }}>{tr(state === 'blocked' ? 'notice.pcBlocked' : 'notice.pcHint')}</Text>
      {state === 'ask' && <Button kind="lane" icon="bell-ring-outline" label={tr('notice.pcOn')} style={{ alignSelf: 'flex-start' }} onPress={() => void askWeb().then(setState)} />}
    </View>
  );
}

type Line = { day: string } | Notice;

export function NoticeList({ panel = false }: { panel?: boolean }) {
  const color = useColors();
  const tr = useT();
  const [group, setGroup] = useState<Group | null>(null);
  const [choosing, setChoosing] = useState(false);
  const q = useNotices(group);
  const loaded = q.isSuccess;
  // Opening the list counts as reading it. What was new stays marked for this visit.
  const [fresh, setFresh] = useState<Set<number>>(new Set());
  const unread = q.rows.filter((n) => !n.read_at).map((n) => n.id);
  const news = unread.join();
  useEffect(() => {
    if (!loaded || !news) return;
    setFresh((old) => new Set([...old, ...news.split(',').map(Number)]));
    api('/api/notifications/read/', { method: 'POST' })
      .then(() => cache.setQueryData(['notices', 'unread'], { count: 0 }))
      .catch(() => undefined);
  }, [loaded, news]);
  const empty = useMutation({ mutationFn: () => api('/api/notifications/clear/', { method: 'POST' }), onSettled: () => cache.invalidateQueries({ queryKey: ['notices'] }) });
  const lines: Line[] = [];
  let last = '';
  const today = new Date().toDateString();
  const before = new Date(Date.now() - 86400000).toDateString();
  for (const n of q.rows) {
    const d = new Date(n.created_at).toDateString();
    if (d !== last) lines.push({ day: d === today ? tr('notice.today') : d === before ? tr('notice.yesterday') : day(n.created_at) });
    last = d;
    lines.push(n);
  }
  const tools = (
    <>
      <IconButton icon={choosing ? 'close' : 'tune-variant'} label={tr('notice.what')} onPress={() => setChoosing(!choosing)} />
      {q.rows.length > 0 && <IconButton icon="trash-can-outline" label={tr('notice.clear')} onPress={() => confirm(tr('notice.clearAsk'), 'notice.clear', () => empty.mutate())} />}
    </>
  );
  return (
    <FlatList
      data={lines} keyExtractor={(l) => ('day' in l ? l.day : String(l.id))} contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 10, width: '100%', maxWidth: panel ? undefined : 780, alignSelf: 'center' }}
      onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage()}
      ListHeaderComponent={
        <View style={{ gap: 14, marginBottom: 2 }}>
          {panel && (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text weight={800} accessibilityRole="header" style={{ fontSize: 24, lineHeight: 34, flex: 1 }}>{tr('nav.notices')}</Text>
              {tools}
              <IconButton icon="close" label={tr('chat.close')} onPress={() => setNoticePanel(false)} />
            </View>
          )}
          <AskBrowser />
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>{choosing ? <Text size="small" weight={700} tint={color.soft}>{tr('nav.settings')}</Text> : <Pills value={group} onChange={setGroup} />}</View>
            {!panel && tools}
          </View>
          {choosing && <Choices />}
          {choosing && <Tunes />}
        </View>
      }
      renderItem={({ item }) => 'day' in item
        ? <View style={{ alignSelf: 'center', backgroundColor: color.mainPale, borderRadius: 16, paddingHorizontal: 15, paddingVertical: 5, marginTop: 8 }}><Text size="small" weight={700} accessibilityRole="header">{item.day}</Text></View>
        : <Card n={item} fresh={fresh.has(item.id) || !item.read_at} onGo={panel ? () => setNoticePanel(false) : undefined} />}
      ListEmptyComponent={
        q.isSuccess ? (
          <View style={{ alignItems: 'center', gap: 6, paddingVertical: 34 }}>
            <Vehicle kind="scooter" width={190} />
            <Text size="big" weight={800}>{tr('notice.none')}</Text>
            <Text tint={color.soft} style={{ textAlign: 'center' }}>{tr('notice.noneHint')}</Text>
          </View>
        ) : <Blank loading={q.isPending} error={q.error} onRetry={q.refetch} />
      }
    />
  );
}
