import { useEffect, useState } from 'react';
import { FlatList, Linking, Platform, Pressable, RefreshControl, View } from 'react-native';

import { DeliveryRow } from '@/components/DeliveryRow';
import { Blank, Button, Notice, Plate, Text, color, confirm } from '@/components/ui';
import { useSession } from '@/lib/api';
import { digits, distance, money, useT, type Key } from '@/lib/i18n';
import { useMyCash, useMyDeliveries, useVehicles } from '@/lib/queries';
import { bestOrder, routeLength } from '@/lib/route';
import { useSync } from '@/lib/sync';
import { endDuty, startDuty, useDuty } from '@/lib/tracking';
import type { Delivery, Status } from '@/lib/types';

const order: Partial<Record<Status, number>> = { on_the_way: 0, assigned: 1 };

export default function Today() {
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
  const known = ['problem.not_yours', 'problem.already_closed', 'problem.vehicle_unavailable'].includes(problemKey);

  return (
    <FlatList
      data={list} keyExtractor={(d) => String(d.id)} renderItem={({ item }) => <DeliveryRow d={item} forDriver />}
      refreshControl={<RefreshControl refreshing={mine.isRefetching} onRefresh={() => void mine.refetch()} />}
      contentContainerStyle={{ paddingBottom: 32 }}
      ListHeaderComponent={
        <View style={{ gap: 14, paddingBottom: 12 }}>
          <DutyPanel />
          <View style={{ paddingHorizontal: 20, gap: 10 }}>
            {problem && (
              <Notice
                tone="bad" text={tr(known ? (problemKey as Key) : 'problem.other', { n: problem.delivery ?? '' })}
                action={{ label: tr('problem.ok'), onPress: () => useSync.setState((s) => ({ problems: s.problems.slice(1) })) }}
              />
            )}
            {waiting > 5 && <Notice text={tr('duty.waiting', { n: waiting })} />}
            {Number(held) > 0 && (
              <View style={{ backgroundColor: color.white, borderRadius: 12, padding: 14 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <Text weight={600} style={{ flex: 1 }}>{tr('cash.mine')}</Text>
                  <Text size="big" weight={700}>{money(held!)}</Text>
                </View>
                <Text size="small" tint={color.soft}>{tr('cash.mineHint')}</Text>
              </View>
            )}
            <Text size="big" weight={600} accessibilityRole="header">{tr('duty.list')}</Text>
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
      ListEmptyComponent={<Blank loading={mine.isPending && mine.fetchStatus !== 'paused'} error={mine.error} onRetry={mine.refetch} text={tr('duty.empty')} />}
    />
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
  const tr = useT();
  const { duty, background } = useDuty();
  const user = useSession((s) => s.user);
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
      <View style={{ backgroundColor: color.ink, padding: 20, gap: 14 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: color.gold }} />
            <Text weight={600} tint={color.white}>{tr('duty.noticeTitle')}</Text>
          </View>
          <Plate plate={on.plate} kind={on.kind} />
        </View>
        <View style={{ flexDirection: 'row', gap: 32 }}>
          <Elapsed since={on.startedAt} />
          <Text weight={700} tint={color.white} style={{ fontSize: 34, lineHeight: 46 }}>{distance(on.distance)}</Text>
        </View>
        <Text size="small" tint="#C9D0D5">{tr(background ? 'duty.sharing' : 'duty.keepOpen')}</Text>
        <Button kind="gold" label={tr('duty.end')} busy={busy} onPress={() => confirm(tr('duty.endAsk'), 'duty.end', () => void run(endDuty))} />
      </View>
    );

  return (
    <View style={{ backgroundColor: color.white, padding: 20, gap: 14 }}>
      <View>
        <Text size="title" weight={700}>{tr('duty.off')}</Text>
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
                  minHeight: 64, padding: 10, gap: 4, borderRadius: 10, borderWidth: 2,
                  borderColor: chosen ? color.ink : color.line, backgroundColor: chosen ? color.goldPale : color.white,
                }}
              >
                <Text size="small" weight={600}>{tr(`kind.${v.kind}`)}</Text>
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
        kind="gold" icon="steering" label={tr('duty.start')} busy={busy} disabled={!vehicle}
        onPress={() => void run(async () => setDenied(!(await startDuty(vehicle!))))}
      />
    </View>
  );
}

function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const minutes = Math.max(0, Math.floor((now - Date.parse(since)) / 60000));
  return (
    <Text weight={700} tint={color.white} style={{ fontSize: 34, lineHeight: 46 }}>
      {digits(`${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`)}
    </Text>
  );
}
