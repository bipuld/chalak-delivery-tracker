import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Linking, Platform, Pressable, RefreshControl, View } from 'react-native';

import { DeliveryRow } from '@/components/DeliveryRow';
import { useMinute } from '@/components/FleetMap';
import { Map } from '@/components/Map';
import { photoUrl, type Marker } from '@/components/mapPage';
import { Greeting, People } from '@/components/home';
import { IdentityTag } from '@/components/identity';
import { Blank, Button, Icon, IconButton, Notice, Plate, StatusTag, Text, UrgentTag, confirm, vehicleIcon } from '@/components/ui';
import { useSession } from '@/lib/api';
import { startCall } from '@/lib/calls';
import { digits, distance, money, useT, type Key } from '@/lib/i18n';
import { useIdentity, useMyCash, useMyDeliveries, usePerson, useVehicles } from '@/lib/queries';
import { bestOrder, routeLength } from '@/lib/route';
import { useSync } from '@/lib/sync';
import { endDuty, startDuty, useDuty } from '@/lib/tracking';
import type { Delivery, Status } from '@/lib/types';
import { useColors } from '@/lib/theme';

const order: Partial<Record<Status, number>> = { on_the_way: 0, assigned: 1 };

export default function Today() {
  const color = useColors();
  const tr = useT();
  const mine = useMyDeliveries();
  const { waiting, problems } = useSync();
  const held = useMyCash().data?.held;
  const list = [...(mine.data ?? [])].sort((a, b) => (order[a.status] ?? 2) - (order[b.status] ?? 2) || Number(b.urgent) - Number(a.urgent) || a.id - b.id);
  const [plan, setPlan] = useState<Plan | null>(null);
  if (plan) list.sort((a, b) => place(plan, a) - place(plan, b));
  const canPlan = list.filter((d) => d.lat != null && order[d.status] != null).length > 1;
  const problem = problems[0];
  const problemKey = `problem.${problem?.code}`;
  const known = ['problem.not_yours', 'problem.already_closed', 'problem.vehicle_unavailable', 'problem.not_verified'].includes(problemKey);

  const next = list.find((d) => order[d.status] != null);
  const rest = list.filter((d) => d !== next);

  return (
    <FlatList
      data={rest} keyExtractor={(d) => String(d.id)} renderItem={({ item }) => <DeliveryRow d={item} forDriver />}
      refreshControl={<RefreshControl refreshing={mine.isRefetching} onRefresh={() => void mine.refetch()} />}
      contentContainerStyle={{ paddingBottom: 20 }}
      ListHeaderComponent={
        <View style={{ gap: 20, paddingBottom: 12 }}>
          <Greeting />
          <DutyPanel />
          <MyMap stops={list} />
          <People />
          <View style={{ paddingHorizontal: 16, gap: 12 }}>
            {problem && (
              <Notice
                tone="bad" text={tr(known ? (problemKey as Key) : 'problem.other', { n: problem.delivery ?? '' })}
                action={{ label: tr('problem.ok'), onPress: () => useSync.setState((s) => ({ problems: s.problems.slice(1) })) }}
              />
            )}
            {waiting > 5 && <Notice text={tr('duty.waiting', { n: waiting })} />}
            {next && <NextStop d={next} />}
            {Number(held) > 0 && (
              <Pressable accessibilityRole="button" onPress={() => router.push('/cash')} style={({ pressed }) => ({ backgroundColor: color.sky, borderRadius: 28, padding: 18, gap: 4, transform: [{ scale: pressed ? 0.98 : 1 }] })}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <Text weight={600} tint={color.onTile} style={{ flex: 1 }}>{tr('cash.mine')}</Text>
                  <Text size="title" weight={800} tint={color.onTile}>{money(held!)}</Text>
                  <Icon name="chevron-right" tint={color.onTile} />
                </View>
                <Text size="small" tint={color.onTile}>{tr('cash.mineHint')}</Text>
              </Pressable>
            )}
            {rest.length > 0 && <Text size="big" weight={700} accessibilityRole="header">{tr('today.more')}</Text>}
            {plan && (
              <Notice
                text={[
                  plan.saved >= 100
                    ? tr('route.done', { km: distance(plan.length), saved: distance(plan.saved) })
                    : tr('route.same'),
                  plan.missing > 0 && tr('route.missing', { n: plan.missing }),
                ].filter(Boolean).join(' ')}
                action={{ label: tr('route.off'), onPress: () => setPlan(null) }}
              />
            )}
            {canPlan && <Button kind="plain" icon="map-marker-path" label={tr('route.plan')} onPress={() => setPlan(makePlan(list))} />}
          </View>
        </View>
      }
      ListEmptyComponent={next ? undefined : <Blank loading={mine.isPending && mine.fetchStatus !== 'paused'} error={mine.error} onRetry={mine.refetch} text={tr('duty.empty')} />}
    />
  );
}

/** The one thing to do now, as large as a sign over the road. */
function NextStop({ d }: { d: Delivery }) {
  const color = useColors();
  const tr = useT();
  const going = d.status === 'on_the_way';
  const directions = () => {
    const to = d.lat != null ? `${d.lat},${d.lng}` : d.address;
    void Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(to)}`);
  };
  return (
    <View style={{ backgroundColor: color.card, borderRadius: 30, padding: 20, gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Text weight={700} tint={color.soft} style={{ flex: 1 }}>{tr(going ? 'today.current' : 'today.next')}</Text>
        {d.urgent && <UrgentTag />}
        <StatusTag status={d.status} />
      </View>
      <View>
        <Text weight={800} style={{ fontSize: 30, lineHeight: 39, letterSpacing: -0.7 }}>{d.address}</Text>
        <Text tint={color.soft}>{d.customer_name}</Text>
      </View>
      {Number(d.cod_amount) > 0 && <Text size="big" weight={700}>{tr('delivery.collect', { amount: money(d.cod_amount) })}</Text>}
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
        <Button icon="arrow-right" label={tr('today.open')} style={{ flex: 1 }} onPress={() => router.push({ pathname: '/delivery/[id]', params: { id: String(d.id) } })} />
        <IconButton filled icon="directions" label={tr('delivery.navigate')} onPress={directions} />
        <IconButton filled icon="phone" label={tr('delivery.call')} onPress={() => void Linking.openURL(`tel:${d.customer_phone}`)} />
      </View>
    </View>
  );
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

function DutyPanel() {
  const color = useColors();
  const tr = useT();
  const { duty, background } = useDuty();
  const user = useSession((s) => s.user);
  const identity = useIdentity().data?.state ?? user?.identity ?? 'none';
  const blocked = !!user?.must_verify && identity !== 'verified';
  const vehicles = useVehicles();
  const usable = vehicles.data?.filter((v) => v.active) ?? [];
  const [picked, setPicked] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [denied, setDenied] = useState(false);
  const vehicle = usable.find((v) => v.id === picked) ?? (usable.length === 1 ? usable[0] : undefined);
  const on = duty?.user === user?.id ? duty : null;

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  }

  if (on)
    return (
      <View style={{ backgroundColor: color.sign, marginHorizontal: 16, borderRadius: 30, padding: 20, gap: 14 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: color.lane }} />
            <Text weight={600} tint={color.onSign}>{tr('duty.noticeTitle')}</Text>
          </View>
          <Plate plate={on.plate} kind={on.kind} />
        </View>
        <View style={{ flexDirection: 'row', gap: 32 }}>
          <Elapsed since={on.startedAt} />
          <Text weight={700} tint={color.onSign} style={{ fontSize: 34, lineHeight: 46 }}>{distance(on.distance)}</Text>
        </View>
        <OfficeCall />
        <Text size="small" tint={color.signSoft}>{tr(background ? 'duty.sharing' : 'duty.keepOpen')}</Text>
        <Button kind="lane" label={tr('duty.end')} busy={busy} onPress={() => confirm(tr('duty.endAsk'), 'duty.end', () => void run(endDuty))} />
      </View>
    );

  const frame = { backgroundColor: color.card, marginHorizontal: 16, borderRadius: 30, padding: 20, gap: 14 };
  if (blocked)
    return (
      <View style={frame}>
        <Text size="title" weight={800}>{tr('id.start')}</Text>
        <IdentityTag state={identity} />
        <Text tint={color.soft}>{tr(identity === 'pending' ? 'id.pendingText' : 'id.why')}</Text>
        <Button icon="shield-account-outline" kind={identity === 'pending' ? 'plain' : 'lane'} label={tr('id.title')} onPress={() => router.push('/identity')} />
      </View>
    );
  return (
    <View style={frame}>
      <View>
        <Text size="title" weight={800}>{tr('duty.off')}</Text>
        <Text tint={color.soft}>{tr('duty.pick')}</Text>
      </View>
      {usable.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }} accessibilityRole="radiogroup">
          {usable.map((v) => {
            const chosen = v.id === vehicle?.id;
            return (
              <Pressable
                key={v.id} onPress={() => setPicked(v.id)} accessibilityRole="radio" accessibilityState={{ checked: chosen }}
                accessibilityLabel={`${tr(`kind.${v.kind}`)} ${v.plate}`}
                style={{
                  minHeight: 64, padding: 12, gap: 5, borderRadius: 18, borderWidth: 2,
                  borderColor: chosen ? color.main : color.line, backgroundColor: chosen ? color.mainPale : color.card,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Icon name={vehicleIcon[v.kind]} size={22} /><Text size="small" weight={600}>{tr(`kind.${v.kind}`)}</Text></View>
                <Plate plate={v.plate} kind={v.kind} />
              </Pressable>
            );
          })}
        </View>
      ) : (
        <Blank loading={vehicles.isPending} error={vehicles.error} onRetry={vehicles.refetch} text={tr('duty.noVehicles')} />
      )}
      {denied && (
        <Notice
          tone="bad" text={tr('duty.denied')}
          action={Platform.OS === 'web' ? undefined : { label: tr('duty.openSettings'), onPress: () => void Linking.openSettings() }}
        />
      )}
      <Button
        kind="lane" icon="steering" label={tr('duty.start')} busy={busy} disabled={!vehicle}
        onPress={() => void run(async () => setDenied(!(await startDuty(vehicle!))))}
      />
    </View>
  );
}

/** Where the driver is, and every stop still open. */
function MyMap({ stops }: { stops: Delivery[] }) {
  const tr = useT();
  const duty = useDuty((s) => s.duty);
  const now = useMinute();
  const photo = photoUrl(usePerson(duty?.user)?.photo);
  if (!duty) return null;
  const markers: Marker[] = stops.filter((d) => d.lat != null && d.lng != null).map((d) => ({ id: String(d.id), lat: d.lat!, lng: d.lng!, look: 'delivery' }));
  if (duty.last) markers.push({ id: 'me', lat: duty.last.lat, lng: duty.last.lng, look: 'driver', kind: duty.kind, photo, stale: now - duty.last.at > 120000 });
  return (
    <View style={{ height: 300, marginHorizontal: 16, borderRadius: 30, overflow: 'hidden' }}>
      <Map controls follow label={tr('nav.map')} markers={markers} fitKey={`${duty.trip}${markers.length}${!!duty.last}`} onMarker={(id) => id !== 'me' && router.push({ pathname: '/delivery/[id]', params: { id } })} />
    </View>
  );
}

function OfficeCall() {
  const tr = useT();
  const color = useColors();
  const id = useSession((s) => s.user?.id);
  if (!id) return null;
  return (
    <View style={{ flexDirection: 'row', gap: 6, marginHorizontal: -10 }}>
      <IconButton icon="message-text-outline" label={tr('today.message')} tint={color.onSign} onPress={() => router.push({ pathname: '/chat/[id]', params: { id: `office-${id}` } })} />
      <IconButton icon="phone" label={tr('call.voice')} tint={color.onSign} onPress={() => void startCall(`office-${id}`, false)} />
      <IconButton icon="video" label={tr('call.video')} tint={color.onSign} onPress={() => void startCall(`office-${id}`, true)} />
    </View>
  );
}

function Elapsed({ since }: { since: string }) {
  const color = useColors();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const minutes = Math.max(0, Math.floor((now - Date.parse(since)) / 60000));
  return (
    <Text weight={700} tint={color.onSign} style={{ fontSize: 34, lineHeight: 46 }}>
      {digits(`${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`)}
    </Text>
  );
}
