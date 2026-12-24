import { router, useIsFocused, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Spark, setAskOpen } from '@/components/Ask';
import { Board } from '@/components/Board';
import { FleetMap } from '@/components/FleetMap';
import { HeaderButtons } from '@/components/HeaderButtons';
import { People, useSky, usePhase } from '@/components/home';
import { LiveCards } from '@/components/LiveCards';
import { PlanCard } from '@/components/Plan';
import { Avatar, Blank, Button, Icon, Section, Skeleton, Stars, Text, UrgentTag, useStyles, type IconName } from '@/components/ui';
import { Vehicle } from '@/components/Vehicle';
import { useSession } from '@/lib/api';
import { useMyPlace, usePlaceName } from '@/lib/here';
import { digits, money, today, useT, type Key } from '@/lib/i18n';
import { useAI, useDeliveries, useDrivers, useLiveDrivers, useOverview, usePlan } from '@/lib/queries';
import { useConnected } from '@/lib/live';
import { useColors, type Colors } from '@/lib/theme';
import type { Overview } from '@/lib/types';
import { useWide } from '@/lib/wide';

const reasonIcon: Record<Overview['attention'][number]['reason'], IconName> = {
  failed: 'alert-circle-outline', late: 'clock-alert-outline', unassigned: 'account-question-outline',
};
const reasonText: Record<Overview['attention'][number]['reason'], Key> = { failed: 'home.failedReason', late: 'home.late', unassigned: 'home.unassigned' };
const list = (show?: string): Href => (show ? { pathname: '/deliveries', params: { show } } : '/deliveries');

export default function ControlRoom() {
  const tr = useT();
  const styles = useStyles();
  const wide = useWide();
  const q = useOverview();
  const open = useDeliveries('open', '');
  const o = q.data;
  const refresh = <RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />;

  if (wide)
    return (
      <ScrollView contentContainerStyle={{ padding: 24, gap: 20 }} refreshControl={refresh}>
        <Bar />
        <Numbers o={o} />
        <View style={{ flexDirection: 'row', gap: 20 }}>
          <View style={{ flex: 1, gap: 20 }}>
            <View style={{ height: 520, borderRadius: 32, overflow: 'hidden' }}><FleetMap /></View>
            <LiveCards />
          </View>
          <View style={{ width: 372, gap: 20 }}>
            <Checks />
            <Suspicious n={o?.to_check ?? 0} />
            <Unplanned n={o?.unassigned ?? 0} />
            {o ? <Attention o={o} /> : <View style={styles.card}><Blank loading={q.isPending} error={q.error} onRetry={q.refetch} /></View>}
            {o && <Rating o={o} />}
          </View>
        </View>
        {open.rows.length > 0 && <Section title={tr('home.board')}><Board rows={open.rows} short /></Section>}
      </ScrollView>
    );
  return (
    <ScrollView contentContainerStyle={{ gap: 24, paddingBottom: 24 }} refreshControl={refresh}>
      <Hero />
      <Categories o={o} />
      <Side><Checks /><Suspicious n={o?.to_check ?? 0} /><Unplanned n={o?.unassigned ?? 0} /></Side>
      <View style={{ gap: 12 }}>
        <Text size="big" weight={700} accessibilityRole="header" style={{ paddingHorizontal: 20 }}>{tr('live.title')}</Text>
        <LiveCards />
      </View>
      <Side>
        {o ? <Attention o={o} /> : <View style={styles.card}><Blank loading={q.isPending} error={q.error} onRetry={q.refetch} /></View>}
        <Pressable accessibilityRole="button" accessibilityLabel={tr('nav.map')} onPress={() => router.push('/map')} style={{ height: 230, borderRadius: 30, overflow: 'hidden' }}>
          <View pointerEvents="none" style={{ flex: 1 }}><FleetMap plain /></View>
        </Pressable>
      </Side>
      <People />
      {o && <Side><Money o={o} /><Rating o={o} /></Side>}
    </ScrollView>
  );
}

const Side = ({ children }: { children: ReactNode }) => <View style={{ paddingHorizontal: 16, gap: 14 }}>{children}</View>;
const useName = () => {
  const phase = usePhase();
  const tr = useT();
  return tr(phase === 'night' ? 'hello.evening' : `hello.${phase}`);
};

/** The top of the phone: who, where, and the way to everything. */
function Hero() {
  const tr = useT();
  const color = useColors();
  const { top } = useSafeAreaInsets();
  const focused = useIsFocused();
  const user = useSession((s) => s.user);
  const place = usePlaceName(useMyPlace());
  const sky = useSky();
  const smart = useAI().data?.ask;
  const live = useLiveDrivers(useConnected()).data;
  return (
    <View style={{ backgroundColor: color.sign, borderBottomLeftRadius: 38, borderBottomRightRadius: 38, paddingTop: top + 10, paddingBottom: 22, paddingHorizontal: 20, gap: 18, overflow: 'hidden' }}>
      {focused && <StatusBar style="light" />}
      <View aria-hidden style={{ position: 'absolute', right: -74, top: top + 66, width: 236, height: 236, borderRadius: 118, backgroundColor: color.lane }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={tr('person.mine')} onPress={() => router.push({ pathname: '/person/[id]', params: { id: String(user!.id) } })}><Avatar id={user?.id} name={user?.name ?? '?'} size={46} /></Pressable>
        <View style={{ flex: 1 }}>
          <Text weight={700} tint={color.onSign} numberOfLines={1}>{user?.company_name}</Text>
          <Text size="small" tint={color.signSoft} numberOfLines={1}>{[place, sky].filter(Boolean).join(', ') || today()}</Text>
        </View>
        <View style={{ marginRight: -14 }}><HeaderButtons tint={color.onSign} /></View>
      </View>
      <View style={{ minHeight: 118, justifyContent: 'center' }}>
        <Text weight={600} tint={color.signSoft}>{useName()}</Text>
        <Text weight={800} tint={color.onSign} numberOfLines={1} accessibilityRole="header" style={{ fontSize: 34, lineHeight: 44, letterSpacing: -1, maxWidth: '54%' }}>{user?.name.split(' ')[0]}</Text>
        <Vehicle kind={live?.[0]?.kind ?? 'van'} width={196} driving={!!live?.length} style={{ position: 'absolute', right: -24, top: -4 }} />
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Pressable accessibilityRole="search" accessibilityLabel={tr('top.search')} onPress={() => router.push(list('search'))} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, height: 54, borderRadius: 27, backgroundColor: color.card, paddingHorizontal: 18 }}>
          <Icon name="magnify" tint={color.soft} />
          <Text tint={color.soft} numberOfLines={1}>{tr('top.search')}</Text>
        </Pressable>
        {smart && <Pressable accessibilityRole="button" accessibilityLabel={tr('ask.title')} onPress={() => router.push('/ask')} style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.93 : 1 }] })}><Spark size={54} soft /></Pressable>}
        <Pressable accessibilityRole="button" accessibilityLabel={tr('delivery.new')} onPress={() => router.push('/delivery/new')} style={({ pressed }) => ({ width: 54, height: 54, borderRadius: 27, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', transform: [{ scale: pressed ? 0.93 : 1 }] })}><Icon name="plus" size={28} tint="#14171A" /></Pressable>
      </View>
    </View>
  );
}

/** The top of the computer's screen. */
function Bar() {
  const tr = useT();
  const color = useColors();
  const user = useSession((s) => s.user);
  const place = usePlaceName(useMyPlace());
  const sky = useSky();
  const smart = useAI().data?.ask;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
      <View style={{ flex: 1, minWidth: 260 }}>
        <Text weight={800} accessibilityRole="header" style={{ fontSize: 30, lineHeight: 40, letterSpacing: -0.8 }}>{`${useName()}, ${user?.name.split(' ')[0]}`}</Text>
        <Text tint={color.soft}>{[today(), place, sky].filter(Boolean).join('  ·  ')}</Text>
      </View>
      {smart && <Button kind="plain" icon="creation" label={tr('ask.title')} onPress={() => setAskOpen(true)} style={{ backgroundColor: color.card }} />}
      <Button kind="lane" icon="plus" label={tr('delivery.new')} onPress={() => router.push('/delivery/new')} />
      <HeaderButtons />
    </View>
  );
}

interface Cell { label: Key; n: string; icon: IconName; to: Href; tint: keyof Colors; back: keyof Colors }
function cells(o: Overview): Cell[] {
  const n = (x: number) => digits(String(x));
  return [
    { label: 'cat.all', n: n(o.open), icon: 'package-variant-closed', to: list(), tint: 'onTile', back: 'lilac' },
    { label: 'home.unassigned', n: n(o.unassigned), icon: 'account-question-outline', to: list('pending'), tint: 'onTile', back: 'butter' },
    { label: 'home.way', n: n(o.on_the_way), icon: 'truck-fast-outline', to: list('on_the_way'), tint: 'onLane', back: 'lane' },
    { label: 'cat.late', n: n(o.late), icon: 'clock-alert-outline', to: list('late'), tint: 'onTile', back: 'rose' },
    { label: 'home.delivered', n: n(o.delivered_today), icon: 'check-circle-outline', to: list('closed'), tint: 'onTile', back: 'mint' },
  ];
}

/** Round shortcuts with the number of each kind. */
function Categories({ o }: { o?: Overview }) {
  const tr = useT();
  const color = useColors();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6, paddingHorizontal: 12, paddingTop: 5 }}>
      {!o ? [0, 1, 2, 3].map((i) => <Skeleton key={i} style={{ width: 66, height: 66, borderRadius: 33, marginHorizontal: 9 }} />) : cells(o).map((c) => (
        <Pressable key={c.label} accessibilityRole="button" accessibilityLabel={`${tr(c.label)}: ${c.n}`} onPress={() => router.push(c.to)} style={({ pressed }) => ({ width: 86, alignItems: 'center', gap: 7, transform: [{ scale: pressed ? 0.94 : 1 }] })}>
          <View style={{ width: 66, height: 66, borderRadius: 33, backgroundColor: color[c.back] as string, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={c.icon} size={29} tint={color[c.tint] as string} />
            <View style={{ position: 'absolute', right: -4, top: -3, minWidth: 27, height: 27, borderRadius: 14, paddingHorizontal: 7, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 6px rgba(0,0,0,0.18)' }}><Text size="small" weight={800}>{c.n}</Text></View>
          </View>
          <Text size="small" weight={600} numberOfLines={2} style={{ textAlign: 'center', fontSize: 13, lineHeight: 17 }}>{tr(c.label)}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/** The day in one strip. */
function Numbers({ o }: { o?: Overview }) {
  const tr = useT();
  const color = useColors();
  if (!o) return <Skeleton style={{ height: 112, borderRadius: 30 }} />;
  const all: Cell[] = [
    { label: 'home.onDuty', n: digits(String(o.on_duty)), icon: 'steering', to: '/map', tint: 'onTile', back: 'sky' }, ...cells(o),
    { label: 'home.cash', n: money(o.cash_held), icon: 'cash-multiple', to: '/cash', tint: 'onTile', back: 'butter' },
  ];
  return (
    <View style={{ flexDirection: 'row', backgroundColor: color.card, borderRadius: 30, padding: 8 }}>
      {all.map((c) => (
        <Pressable key={c.label} accessibilityRole="button" accessibilityLabel={`${tr(c.label)}: ${c.n}`} onPress={() => router.push(c.to)} style={(s) => ({ flex: 1, gap: 10, padding: 14, borderRadius: 24, backgroundColor: (s as { hovered?: boolean }).hovered ? color.press : undefined })}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ width: 38, height: 38, borderRadius: 14, backgroundColor: color[c.back] as string, alignItems: 'center', justifyContent: 'center' }}><Icon name={c.icon} size={21} tint={color[c.tint] as string} /></View>
            <Text weight={800} numberOfLines={1} style={{ fontSize: c.n.length > 5 ? 19 : 28, lineHeight: 38, letterSpacing: -0.6, flexShrink: 1 }}>{c.n}</Text>
          </View>
          <Text size="small" tint={color.soft} numberOfLines={1}>{tr(c.label)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function Checks() {
  const tr = useT();
  const color = useColors();
  const n = useDrivers().data?.filter((d) => d.identity === 'pending').length ?? 0;
  if (!n) return null;
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push('/team')} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: color.lanePale, borderRadius: 24, padding: 16 }}>
      <Icon name="shield-account-outline" />
      <Text weight={600} style={{ flex: 1 }}>{tr('home.waiting', { n })}</Text>
      <Icon name="chevron-right" />
    </Pressable>
  );
}

/** Deliveries where something does not fit. */
function Suspicious({ n }: { n: number }) {
  const tr = useT();
  const color = useColors();
  if (!n) return null;
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push(list('check'))} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: color.redPale, borderRadius: 24, padding: 16 }}>
      <Icon name="eye-outline" tint={color.red} />
      <Text weight={600} style={{ flex: 1 }}>{tr('check.home', { n: digits(String(n)) })}</Text>
      <Icon name="chevron-right" />
    </Pressable>
  );
}

/** Deliveries without a driver, and one button that shares them out. */
function Unplanned({ n }: { n: number }) {
  const tr = useT();
  const color = useColors();
  const [asked, setAsked] = useState(false);
  const [done, setDone] = useState(false);
  const plan = usePlan(asked && !done);
  if (!n && !asked) return null;
  return (
    <View style={{ backgroundColor: asked ? color.card : color.butter, borderRadius: 30, padding: 18, gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text size="big" weight={800} tint={asked ? color.text : color.onTile}>{asked ? tr('plan.head') : n === 1 ? tr('plan.one') : tr('plan.title', { n })}</Text>
          {!asked && <Text size="small" tint={color.onTile}>{tr('plan.text')}</Text>}
        </View>
        {asked && <Pressable accessibilityRole="button" accessibilityLabel={tr('chat.close')} hitSlop={12} onPress={() => { setAsked(false); setDone(false); }}><Icon name="close" /></Pressable>}
      </View>
      {!asked ? <Button icon="map-marker-path" label={tr('plan.go')} onPress={() => setAsked(true)} style={{ backgroundColor: '#14171A' }} light />
        : plan.data?.length ? <PlanCard items={plan.data} onDone={() => setDone(true)} />
        : <Blank loading={plan.isPending} error={plan.error} onRetry={plan.refetch} text={tr('plan.none')} />}
    </View>
  );
}

function Attention({ o }: { o: Overview }) {
  const tr = useT();
  const color = useColors();
  const styles = useStyles();
  return (
    <Section title={tr('home.attention')}>
      <View style={styles.card}>
        {o.attention.length ? o.attention.slice(0, 6).map((a) => (
          <Pressable
            key={a.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/delivery/[id]', params: { id: String(a.id) } })}
            style={(s) => [styles.row, { backgroundColor: s.pressed || (s as { hovered?: boolean }).hovered ? color.press : color.card }]}
          >
            <View style={{ width: 42, height: 42, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: a.reason === 'unassigned' ? color.press : color.redPale }}><Icon name={reasonIcon[a.reason]} tint={a.reason === 'unassigned' ? color.soft : color.red} /></View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text weight={700} numberOfLines={1} style={{ flexShrink: 1 }}>{a.customer_name}</Text>
                {a.urgent && <UrgentTag />}
              </View>
              <Text size="small" tint={color.soft} numberOfLines={1}>{`${tr(reasonText[a.reason])}, ${a.address}`}</Text>
            </View>
          </Pressable>
        )) : <Blank loading={false} text={tr('home.fine')} />}
      </View>
    </Section>
  );
}

function Money({ o }: { o: Overview }) {
  const tr = useT();
  const color = useColors();
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push('/cash')} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: color.sky, borderRadius: 28, padding: 18 }}>
      <Icon name="cash-multiple" size={28} tint={color.onTile} />
      <Text weight={700} tint={color.onTile} style={{ flex: 1 }}>{tr('home.cash')}</Text>
      <Text size="big" weight={800} tint={color.onTile}>{money(o.cash_held)}</Text>
    </Pressable>
  );
}

function Rating({ o }: { o: Overview }) {
  const tr = useT();
  const color = useColors();
  return (
    <View style={{ backgroundColor: color.card, borderRadius: 28, padding: 18, gap: 4 }}>
      <Text weight={700}>{tr('home.rating')}</Text>
      {o.rating != null ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text weight={800} style={{ fontSize: 30, lineHeight: 40 }}>{digits(String(o.rating))}</Text>
          <Stars n={o.rating} />
          <Text size="small" tint={color.soft}>{tr('home.ratings', { n: o.ratings })}</Text>
        </View>
      ) : <Text tint={color.soft}>{tr('home.ratingNone')}</Text>}
    </View>
  );
}
