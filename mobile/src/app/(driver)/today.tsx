import { router, useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DeliveryRow } from '@/components/DeliveryRow';
import { useMinute } from '@/components/FleetMap';
import { HeaderButtons } from '@/components/HeaderButtons';
import { People, usePhase } from '@/components/home';
import { IdentityTag } from '@/components/identity';
import { Map } from '@/components/Map';
import { photoUrl, type Marker } from '@/components/mapPage';
import { Sheet } from '@/components/Sheet';
import { Slide } from '@/components/Slide';
import { Avatar, Blank, Button, Icon, IconButton, Notice, Plate, Text, UrgentTag, confirm } from '@/components/ui';
import { Vehicle } from '@/components/Vehicle';
import { useSession } from '@/lib/api';
import { startCall } from '@/lib/calls';
import { API_URL } from '@/lib/config';
import { useMyPlace, usePlaceName } from '@/lib/here';
import { digits, distance, money, useT, type Key } from '@/lib/i18n';
import { markDelivery, useIdentity, useMyCash, useMyDeliveries, usePerson, useVehicles, useWay } from '@/lib/queries';
import { bestOrder, routeLength } from '@/lib/route';
import { useSync } from '@/lib/sync';
import { endDuty, startDuty, useDuty } from '@/lib/tracking';
import type { Delivery, Status } from '@/lib/types';
import { useColors } from '@/lib/theme';
import { useWide } from '@/lib/wide';

const order: Partial<Record<Status, number>> = { on_the_way: 0, assigned: 1 };

/** The driver's day: a map with the road to the next stop, and one panel that says what to do now. */
/** An Android phone that shows the website: the app is the better place, because it keeps the location going. */
const inBrowser = Platform.OS === 'web' && /Android/.test(globalThis.navigator?.userAgent ?? '');

export default function Today() {
  const tr = useT();
  const color = useColors();
  const { top } = useSafeAreaInsets();
  const focused = useIsFocused();
  const wide = useWide();
  const user = useSession((s) => s.user);
  const mine = useMyDeliveries();
  const { waiting, problems } = useSync();
  const held = useMyCash().data?.held;
  const { duty } = useDuty();
  const on = duty?.user === user?.id ? duty : null;
  const [size, setSize] = useState(0);
  const [cover, setCover] = useState(300);
  const [plan, setPlan] = useState<Plan | null>(null);

  const list = [...(mine.data ?? [])].sort((a, b) => (order[a.status] ?? 2) - (order[b.status] ?? 2) || Number(b.urgent) - Number(a.urgent) || a.id - b.id);
  if (plan) list.sort((a, b) => place(plan, a) - place(plan, b));
  const open = list.filter((d) => order[d.status] != null);
  const next = open[0];
  const rest = list.filter((d) => d !== next);
  const canPlan = open.filter((d) => d.lat != null).length > 1;
  const problem = problems[0];
  const problemKey = `problem.${problem?.code}`;
  const known = ['problem.not_yours', 'problem.already_closed', 'problem.vehicle_unavailable', 'problem.not_verified', 'problem.no_email', 'problem.licence_expired'].includes(problemKey);

  const mineHere = useMyPlace();
  const from = on?.last ?? mineHere;
  const way = useWay(from, next, on?.kind).data;
  const now = useMinute();
  const photo = photoUrl(usePerson(user?.id)?.photo);
  const markers: Marker[] = open.filter((d) => d.lat != null && d.lng != null).map((d) => ({ id: String(d.id), lat: d.lat!, lng: d.lng!, look: d === next ? 'delivery' : 'faded' }));
  if (on?.last) markers.push({ id: 'me', lat: on.last.lat, lng: on.last.lng, look: 'driver', kind: on.kind, photo, moving: next?.status === 'on_the_way', stale: now - on.last.at > 120000 });

  return (
    <View style={{ flex: 1 }} onLayout={(e) => setSize(e.nativeEvent.layout.height)}>
      {focused && <StatusBar style={color.dark ? 'light' : 'dark'} />}
      <Map
        controls follow label={tr('nav.map')} markers={markers} path={next && way?.roads && from ? way.path : undefined} room={{ top: top + 74, bottom: wide ? 0 : cover, left: wide ? 460 : 0 }}
        fitKey={`${on?.trip}${next?.id}${next?.status}${!!on?.last}`} onMarker={(id) => id !== 'me' && router.push({ pathname: '/delivery/[id]', params: { id } })}
      />
      <TopBar top={top} />
      {size > 0 && (
        <Sheet
          height={size} top={top + 86} onCover={setCover}
          head={
            <View style={{ paddingHorizontal: 18, paddingBottom: 16, gap: 12 }}>
              {problem && (
                <Notice
                  tone="bad" text={tr(known ? (problemKey as Key) : 'problem.other', { n: problem.delivery ?? '' })}
                  action={{ label: tr('problem.ok'), onPress: () => useSync.setState((s) => ({ problems: s.problems.slice(1) })) }}
                />
              )}
              {!on && inBrowser && <Notice text={tr('app.getWhy')} action={{ label: tr('app.get'), onPress: () => void Linking.openURL(`${API_URL}/get/`) }} />}
              {!on ? <StartDuty /> : next ? <NextStop d={next} minutes={way?.minutes} away={way?.distance_m} left={open.length} /> : <Resting loading={mine.isPending && mine.fetchStatus !== 'paused'} />}
            </View>
          }
        >
          {on && <OnDuty left={open.length} />}
          {Number(held) > 0 && (
            <Pressable accessibilityRole="button" onPress={() => router.push('/cash')} style={({ pressed }) => ({ marginHorizontal: 18, backgroundColor: color.butter, borderRadius: 26, padding: 18, flexDirection: 'row', alignItems: 'center', gap: 12, transform: [{ scale: pressed ? 0.98 : 1 }] })}>
              <Icon name="cash-multiple" size={28} tint={color.onTile} />
              <View style={{ flex: 1 }}>
                <Text weight={700} tint={color.onTile}>{tr('cash.mine')}</Text>
                <Text size="small" tint={color.onTile}>{tr('cash.mineHint')}</Text>
              </View>
              <Text size="big" weight={800} tint={color.onTile}>{money(held!)}</Text>
            </Pressable>
          )}
          {waiting > 5 && <View style={{ paddingHorizontal: 18 }}><Notice text={tr('duty.waiting', { n: waiting })} /></View>}
          <View style={{ gap: 10 }}>
            {rest.length > 0 && <Text size="big" weight={700} accessibilityRole="header" style={{ paddingHorizontal: 20 }}>{tr('today.more')}</Text>}
            {(plan || canPlan) && (
              <View style={{ paddingHorizontal: 18, gap: 10 }}>
                {plan && (
                  <Notice
                    text={[plan.saved >= 100 ? tr('route.done', { km: distance(plan.length), saved: distance(plan.saved) }) : tr('route.same'), plan.missing > 0 && tr('route.missing', { n: plan.missing })].filter(Boolean).join(' ')}
                    action={{ label: tr('route.off'), onPress: () => setPlan(null) }}
                  />
                )}
                {canPlan && !plan && <Button kind="plain" icon="map-marker-path" label={tr('route.plan')} onPress={() => setPlan(makePlan(list))} />}
              </View>
            )}
            <View>{rest.map((d) => <DeliveryRow key={d.id} d={d} forDriver />)}</View>
            {!list.length && <Blank loading={mine.isPending && mine.fetchStatus !== 'paused'} error={mine.error} onRetry={mine.refetch} text={tr('duty.empty')} />}
          </View>
          <View style={{ paddingHorizontal: wide ? 18 : 0 }}><People /></View>
          {on && <View style={{ paddingHorizontal: 18 }}><Button kind="danger" icon="flag-checkered" label={tr('duty.end')} onPress={() => confirm(tr('duty.endAsk'), 'duty.end', () => void endDuty())} /></View>}
        </Sheet>
      )}
    </View>
  );
}

/** Who and where, floating over the map. */
function TopBar({ top }: { top: number }) {
  const tr = useT();
  const color = useColors();
  const phase = usePhase();
  const user = useSession((s) => s.user);
  const name = usePlaceName(useMyPlace());
  const shade = { backgroundColor: color.card, boxShadow: '0 4px 18px rgba(0,0,0,0.14)' };
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: top + 10, left: 14, right: 14, flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
      <Pressable
        accessibilityRole="button" accessibilityLabel={tr('person.mine')} onPress={() => router.push({ pathname: '/person/[id]', params: { id: String(user!.id) } })}
        style={({ pressed }) => ({ ...shade, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 30, padding: 6, paddingRight: 18, opacity: pressed ? 0.85 : 1 })}
      >
        <Avatar id={user?.id} name={user?.name ?? '?'} size={44} />
        <View style={{ flexShrink: 1 }}>
          <Text size="small" tint={color.soft} numberOfLines={1}>{name ?? tr(phase === 'night' ? 'hello.evening' : `hello.${phase}`)}</Text>
          <Text weight={800} numberOfLines={1}>{user?.name.split(' ')[0]}</Text>
        </View>
      </Pressable>
      <View style={{ ...shade, borderRadius: 30, paddingLeft: 6, justifyContent: 'center', height: 56 }}><HeaderButtons /></View>
    </View>
  );
}

const callIt = (d: Delivery) => void Linking.openURL(`tel:${d.customer_phone}`);
function openMaps(d: Delivery) {
  const to = d.lat != null ? `${d.lat},${d.lng}` : d.address;
  void Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(to)}`);
}

/** The one thing to do now. */
function NextStop({ d, minutes, away, left }: { d: Delivery; minutes?: number; away?: number; left: number }) {
  const color = useColors();
  const tr = useT();
  const going = d.status === 'on_the_way';
  const show = () => router.push({ pathname: '/delivery/[id]', params: { id: String(d.id) } });
  return (
    <View style={{ gap: 14 }}>
      <Pressable accessibilityRole="button" onPress={show} style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text size="small" weight={700} tint={going ? color.lane : color.soft}>{tr(going ? 'go.now' : 'today.next')}</Text>
            {d.urgent && <UrgentTag />}
          </View>
          <Text weight={800} numberOfLines={2} style={{ fontSize: 24, lineHeight: 30, letterSpacing: -0.5 }}>{d.address}</Text>
          <Text tint={color.soft} numberOfLines={1}>{[d.customer_name, Number(d.cod_amount) > 0 && tr('delivery.collect', { amount: money(d.cod_amount) })].filter(Boolean).join(', ')}</Text>
        </View>
        {minutes != null && (
          <View accessible accessibilityLabel={tr('track.eta', { n: minutes })} style={{ minWidth: 78, alignItems: 'center', backgroundColor: color.sign, borderRadius: 24, paddingVertical: 10, paddingHorizontal: 12 }}>
            <Text weight={800} tint={color.onSign} style={{ fontSize: 28, lineHeight: 32 }}>{digits(String(minutes))}</Text>
            <Text size="small" weight={600} tint={color.signSoft}>{tr('go.min')}</Text>
          </View>
        )}
      </Pressable>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text size="small" weight={600} tint={color.soft} style={{ flex: 1 }}>{[away != null && tr('go.away', { km: distance(away) }), left === 1 ? tr('go.stop1') : tr('go.stops', { n: left })].filter(Boolean).join(', ')}</Text>
        <IconButton filled icon="phone" label={tr('delivery.call')} onPress={() => callIt(d)} />
        <IconButton filled icon="directions" label={tr('delivery.navigate')} onPress={() => openMaps(d)} />
      </View>
      {going ? <Slide look="main" icon="map-marker-check" label={tr('slide.arrive')} onDone={() => router.push({ pathname: '/delivery/[id]', params: { id: String(d.id), finish: '1' } })} /> : <Slide icon="steering" label={tr('slide.start')} onDone={() => void markDelivery(d, 'on_the_way')} />}
    </View>
  );
}

function Resting({ loading }: { loading: boolean }) {
  const tr = useT();
  const kind = useDuty((s) => s.duty?.kind) ?? 'van';
  if (loading) return <Blank loading />;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Text size="big" weight={700} style={{ flex: 1 }}>{tr('go.none')}</Text>
      <Vehicle kind={kind} width={130} />
    </View>
  );
}

function OnDuty({ left }: { left: number }) {
  const tr = useT();
  const color = useColors();
  const { duty, background } = useDuty();
  const id = useSession((s) => s.user?.id);
  if (!duty) return null;
  const number = (value: string, label: Key) => (
    <View key={label} style={{ flex: 1 }}>
      <Text weight={800} tint={color.onSign} numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 25, lineHeight: 34 }}>{value}</Text>
      <Text size="small" tint={color.signSoft}>{tr(label)}</Text>
    </View>
  );
  return (
    <View style={{ marginHorizontal: 18, backgroundColor: color.sign, borderRadius: 30, padding: 18, gap: 12, overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1, gap: 8 }}>
          <Text weight={700} tint={color.onSign}>{tr('duty.noticeTitle')}</Text>
          <Plate plate={duty.plate} kind={duty.kind} />
        </View>
        <Vehicle kind={duty.kind} width={142} style={{ marginVertical: -14, marginRight: -8 }} />
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Elapsed since={duty.startedAt}>{(text) => number(text, 'go.time')}</Elapsed>
        {number(distance(duty.distance), 'go.distance')}
        {number(digits(String(left)), 'go.left')}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text size="small" tint={color.signSoft} style={{ flex: 1 }}>{tr(background ? 'duty.sharing' : 'duty.keepOpen')}</Text>
        <IconButton icon="message-text-outline" label={tr('today.message')} tint={color.onSign} onPress={() => router.push({ pathname: '/chat/[id]', params: { id: `office-${id}` } })} />
        <IconButton icon="phone" label={tr('call.voice')} tint={color.onSign} onPress={() => void startCall(`office-${id}`, false)} />
        <IconButton icon="video" label={tr('call.video')} tint={color.onSign} onPress={() => void startCall(`office-${id}`, true)} />
      </View>
    </View>
  );
}

/** Choose a vehicle, then slide. */
function StartDuty() {
  const color = useColors();
  const tr = useT();
  const user = useSession((s) => s.user);
  const identity = useIdentity().data?.state ?? user?.identity ?? 'none';
  const blocked = !!user?.must_verify && identity !== 'verified';
  const vehicles = useVehicles();
  const usable = vehicles.data?.filter((v) => v.active) ?? [];
  const [picked, setPicked] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [denied, setDenied] = useState(false);
  const vehicle = usable.find((v) => v.id === picked) ?? usable[0];

  if (blocked)
    return (
      <View style={{ gap: 12 }}>
        <Text size="title" weight={800}>{tr('id.start')}</Text>
        <IdentityTag state={identity} />
        <Text tint={color.soft}>{tr(identity === 'pending' ? 'id.pendingText' : 'id.why')}</Text>
        <Button icon="shield-account-outline" kind={identity === 'pending' ? 'plain' : 'lane'} label={tr('id.title')} onPress={() => router.push('/identity')} />
      </View>
    );
  const start = async () => {
    setBusy(true);
    try {
      setDenied(!(await startDuty(vehicle!)));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: 14 }}>
      <View>
        <Text size="title" weight={800}>{tr('go.ready')}</Text>
        <Text tint={color.soft}>{tr('go.pick')}</Text>
      </View>
      {usable.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -18 }} contentContainerStyle={{ gap: 10, paddingHorizontal: 18 }} accessibilityRole="radiogroup">
          {usable.map((v) => {
            const chosen = v.id === vehicle?.id;
            return (
              <Pressable
                key={v.id} onPress={() => setPicked(v.id)} accessibilityRole="radio" accessibilityState={{ checked: chosen }} accessibilityLabel={`${tr(`kind.${v.kind}`)} ${v.plate}`}
                style={{ width: 158, height: 158, borderRadius: 28, padding: 14, backgroundColor: chosen ? color.sign : color.card, overflow: 'hidden' }}
              >
                <Text weight={700} tint={chosen ? color.onSign : color.text}>{tr(`kind.${v.kind}`)}</Text>
                <Vehicle kind={v.kind} width={142} style={{ alignSelf: 'center', marginTop: -10, marginBottom: -12 }} />
                <Plate plate={v.plate} kind={v.kind} />
              </Pressable>
            );
          })}
        </ScrollView>
      ) : (
        <Blank loading={vehicles.isPending} error={vehicles.error} onRetry={vehicles.refetch} text={tr('duty.noVehicles')} />
      )}
      {denied && <Notice tone="bad" text={tr('duty.denied')} action={Platform.OS === 'web' ? undefined : { label: tr('duty.openSettings'), onPress: () => void Linking.openSettings() }} />}
      <Button kind="lane" icon="steering" label={tr('go.start')} busy={busy} disabled={!vehicle} onPress={() => void start()} style={{ minHeight: 62, borderRadius: 31 }} />
    </View>
  );
}

function Elapsed({ since, children }: { since: string; children: (text: string) => React.ReactNode }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const minutes = Math.max(0, Math.floor((now - Date.parse(since)) / 60000));
  return children(digits(`${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`));
}

interface Plan { ids: number[]; length: number; saved: number; missing: number }

const place = (plan: Plan, d: Delivery) => {
  const i = plan.ids.indexOf(d.id);
  return i < 0 ? plan.ids.length : i; // new since the plan, or without a place on the map
};

/** Made when the driver asks, so the list never jumps while they are riding. */
function makePlan(list: Delivery[]): Plan {
  const open = list.filter((d) => order[d.status] != null);
  const stops = open.flatMap((d) => (d.lat != null && d.lng != null ? [{ id: d.id, status: d.status, lat: d.lat, lng: d.lng }] : []));
  const going = stops.filter((s) => s.status === 'on_the_way'); // already promised, so these stay first
  const later = stops.filter((s) => s.status !== 'on_the_way');
  const here = useDuty.getState().duty?.last ?? null;
  const first = bestOrder(here, going);
  const route = [...first, ...bestOrder(first.at(-1) ?? here, later)];
  const length = routeLength(here, route);
  return { ids: route.map((s) => s.id), length, saved: routeLength(here, stops) - length, missing: open.length - stops.length };
}
