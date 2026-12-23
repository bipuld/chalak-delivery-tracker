import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, RefreshControl, ScrollView, Share, View } from 'react-native';

import { useSave } from '@/components/Form';
import { Map } from '@/components/Map';
import { Blank, Button, Notice, Section, StatusTag, Text, color, confirm, errorText, styles } from '@/components/ui';
import { ApiError, api, useSession } from '@/lib/api';
import { digits, money, t, useT, when, type Key } from '@/lib/i18n';
import { cache, markDelivery, useDelivery, useDrivers } from '@/lib/queries';
import type { Delivery } from '@/lib/types';

const isOpen = (d: Delivery) => ['pending', 'assigned', 'on_the_way'].includes(d.status);

export default function DeliveryScreen() {
  const tr = useT();
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  const role = useSession((s) => s.user?.role);
  const q = useDelivery(id);
  const d = q.data;
  const title = tr('delivery.number', { n: digits(String(id)) });

  if (!d)
    return (
      <>
        <Stack.Screen options={{ title }} />
        <Blank loading={q.isPending && q.fetchStatus !== 'paused'} error={q.error ?? new ApiError(0)} onRetry={q.refetch} />
      </>
    );

  const cash = Number(d.cod_amount) > 0;
  const directions = () => {
    const to = d.lat != null ? `${d.lat},${d.lng}` : d.address;
    void Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(to)}`);
  };
  return (
    <ScrollView contentContainerStyle={styles.page} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
      <Stack.Screen options={{ title }} />
      <View style={{ gap: 6 }}>
        <StatusTag status={d.status} />
        {!!d.eta_minutes && d.status === 'on_the_way' && <Text size="big" weight={600}>{tr('delivery.eta', { n: d.eta_minutes })}</Text>}
        <Text size="title" weight={700} selectable>{d.address}</Text>
        <Text size="big">{d.customer_name}</Text>
        <Text size="big" weight={600}>{cash ? tr('delivery.collect', { amount: money(d.cod_amount) }) : tr('delivery.paid')}</Text>
        {!!d.notes && <Notice text={d.notes} />}
        {d.risk && isOpen(d) && <Notice tone="bad" text={`${tr('risk.title')} ${tr(`risk.${d.risk.reason}`)}`} />}
        {role === 'dispatcher' && <Text tint={color.soft}>{`${tr('delivery.driver')}: ${d.driver_name ?? tr('common.none')}`}</Text>}
      </View>
      {d.lat != null && d.lng != null && (
        <View style={{ height: 200, borderRadius: 12, overflow: 'hidden' }}>
          <Map label={d.address} fitKey={`${d.lat},${d.lng}`} markers={[{ id: 'd', lat: d.lat, lng: d.lng, look: 'delivery' }]} />
        </View>
      )}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button kind="plain" icon="phone" label={tr('delivery.call')} style={{ flex: 1 }} onPress={() => void Linking.openURL(`tel:${d.customer_phone}`)} />
        <Button kind="plain" icon="directions" label={tr('delivery.navigate')} style={{ flex: 1 }} onPress={directions} />
      </View>
      {role === 'driver' ? <DriverActions d={d} /> : <DispatcherActions d={d} />}
      {!!d.events?.length && (
        <Section title={tr('delivery.history')}>
          <View style={{ borderLeftWidth: 2, borderColor: '#AEB7BE', paddingLeft: 16, gap: 14 }}>
            {d.events.map((e) => (
              <View key={e.id}>
                <Text weight={600}>{tr(`status.${e.status}`)}</Text>
                <Text size="small" tint={color.soft}>{[when(e.occurred_at), e.actor_name].filter(Boolean).join(', ')}</Text>
                {!!e.note && <Text size="small">{e.note}</Text>}
              </View>
            ))}
          </View>
        </Section>
      )}
    </ScrollView>
  );
}

const REASONS: Key[] = ['reason.away', 'reason.phone', 'reason.address', 'reason.refused', 'reason.other'];

function DriverActions({ d }: { d: Delivery }) {
  const tr = useT();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  if (d.status !== 'assigned' && d.status !== 'on_the_way') return null;

  async function mark(status: 'on_the_way' | 'delivered' | 'failed', note = '') {
    setBusy(true);
    try {
      await markDelivery(d, status, note);
      if (status !== 'on_the_way') router.back();
    } finally {
      setBusy(false);
      setAsking(false);
    }
  }

  if (asking)
    return (
      <Section title={tr('delivery.why')}>
        {REASONS.map((r) => <Button key={r} kind="plain" label={tr(r)} disabled={busy} onPress={() => void mark('failed', t(r))} />)}
        <Button kind="plain" icon="arrow-left" label={tr('common.back')} onPress={() => setAsking(false)} />
      </Section>
    );
  const cash = Number(d.cod_amount) > 0;
  return (
    <View style={{ gap: 10 }}>
      {d.status === 'assigned' ? (
        <Button kind="gold" icon="truck-fast-outline" label={tr('delivery.start')} busy={busy} onPress={() => void mark('on_the_way')} />
      ) : (
        <Button icon="check" busy={busy} label={cash ? tr('delivery.doneCash', { amount: money(d.cod_amount) }) : tr('delivery.done')} onPress={() => void mark('delivered')} />
      )}
      <Button kind="danger" label={tr('delivery.fail')} disabled={busy} onPress={() => setAsking(true)} />
    </View>
  );
}

function DispatcherActions({ d }: { d: Delivery }) {
  const tr = useT();
  const save = useSave();
  const [choosing, setChoosing] = useState(false);
  const drivers = useDrivers(choosing);
  const open = isOpen(d);

  const act = (path: string, body?: unknown) =>
    save.run(async () => {
      setChoosing(false);
      try {
        cache.setQueryData(['delivery', d.id], await api<Delivery>(`/api/deliveries/${d.id}/${path}/`, { method: 'POST', body }));
      } finally {
        void cache.invalidateQueries({ queryKey: ['deliveries'] });
        void cache.invalidateQueries({ queryKey: ['delivery', d.id] });
      }
    });

  if (choosing)
    return (
      <Section title={tr('delivery.assign')}>
        {drivers.data ? (
          drivers.data
            .filter((x) => x.is_active && (x.id !== d.driver || d.status === 'failed'))
            .map((x) => <Button key={x.id} kind="plain" label={x.name} onPress={() => void act('assign', { driver: x.id })} />)
        ) : (
          <Blank loading={drivers.isPending} error={drivers.error} onRetry={drivers.refetch} />
        )}
        {d.driver != null && open && <Button kind="danger" label={tr('delivery.unassign')} onPress={() => void act('assign', { driver: null })} />}
        <Button kind="plain" icon="arrow-left" label={tr('common.back')} onPress={() => setChoosing(false)} />
      </Section>
    );

  const assignLabel = d.status === 'failed' ? 'delivery.again' : d.driver ? 'delivery.reassign' : 'delivery.assign';
  return (
    <View style={{ gap: 10 }}>
      {!!save.error && (
        <Notice tone="bad" text={save.error instanceof ApiError && save.error.status === 409 ? tr('delivery.changed') : errorText(save.error)} />
      )}
      {(open || d.status === 'failed') && (
        <Button kind={d.driver && open ? 'plain' : 'main'} icon="account-arrow-right-outline" label={tr(assignLabel)} busy={save.busy} onPress={() => setChoosing(true)} />
      )}
      {open && (
        <Button kind="plain" icon="share-variant-outline" label={tr('delivery.share')} onPress={() => void shareLink(d)} />
      )}
      {(open || d.status === 'failed') && (
        <Button kind="danger" label={tr('delivery.cancel')} disabled={save.busy} onPress={() => confirm(tr('delivery.cancelAsk'), 'delivery.cancel', () => void act('cancel'))} />
      )}
    </View>
  );
}

async function shareLink(d: Delivery) {
  try {
    await Share.share({ message: t('delivery.shareText', { url: d.tracking_url }) });
  } catch {
    void Linking.openURL(d.tracking_url); // browsers without a share sheet
  }
}
