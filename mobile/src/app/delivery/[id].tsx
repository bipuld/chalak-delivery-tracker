import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Image, Linking, Pressable, RefreshControl, ScrollView, Share, View } from 'react-native';

import { goBack } from '@/lib/back';
import { useSave } from '@/components/Form';
import { DriverPick } from '@/components/DriverPick';
import { driving, useMinute } from '@/components/FleetMap';
import { Map } from '@/components/Map';
import { photoUrl, type Marker } from '@/components/mapPage';
import { CheckTag } from '@/components/DeliveryRow';
import { Avatar, Blank, Button, Icon, Notice, Field, IconButton, Section, Stars, StatusTag, Text, UrgentTag, confirm, errorText, useStyles } from '@/components/ui';
import { ApiError, api, useSession } from '@/lib/api';
import { startCall } from '@/lib/calls';
import { day, digits, distance, money, t, useT, when, type Key } from '@/lib/i18n';
import { useConnected } from '@/lib/live';
import { cache, markDelivery, useDelivery, useDrivers, useLiveDrivers, usePerson, usePhoto, useWay } from '@/lib/queries';
import { useDuty } from '@/lib/tracking';
import { takePhoto } from '@/lib/photo';
import type { Delivery, Flag } from '@/lib/types';
import { useColors } from '@/lib/theme';

const isOpen = (d: Delivery) => ['pending', 'assigned', 'on_the_way'].includes(d.status);

export default function DeliveryScreen() {
  const color = useColors();
  const styles = useStyles();
  const tr = useT();
  const asked = useLocalSearchParams<{ id: string; finish?: string }>();
  const id = Number(asked.id);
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
    <ScrollView contentContainerStyle={{ paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
      <Stack.Screen options={{ title }} />
      {d.lat != null && d.lng != null && (
        <View style={{ height: 340 }}>
          <DeliveryMap d={d} lat={d.lat} lng={d.lng} />
        </View>
      )}
      <View style={[styles.page, { gap: 20, backgroundColor: color.page, borderTopLeftRadius: 32, borderTopRightRadius: 32, marginTop: d.lat != null ? -30 : 0, paddingTop: 22, paddingBottom: 0 }]}>
      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <StatusTag status={d.status} />
          {d.urgent && isOpen(d) && <UrgentTag />}
          {d.to_check && <CheckTag />}
        </View>
        {!!d.eta_minutes && d.status === 'on_the_way' && <Text size="big" weight={600}>{tr('delivery.eta', { n: d.eta_minutes })}</Text>}
        <Text size="title" weight={700} selectable>{d.address}</Text>
        <Text size="big">{d.customer_name}</Text>
        {!!d.reference && <Text size="small" weight={600} tint={color.soft}>{tr('delivery.reference', { ref: d.reference })}</Text>}
        <Text size="big" weight={600}>{d.status === 'delivered' && d.cash_collected != null && cash ? tr('delivery.got', { amount: money(d.cash_collected), due: money(d.cod_amount) }) : cash ? tr('delivery.collect', { amount: money(d.cod_amount) }) : tr('delivery.paid')}</Text>
        {!!d.cash_note && <Text>{d.cash_note}</Text>}
        {d.scheduled_for && <Text>{tr('delivery.for', { day: day(`${d.scheduled_for}T12:00:00`) })}</Text>}
        {!!d.recipient_name && <Text>{tr('delivery.tookIt', { name: d.recipient_name })}</Text>}
        {!!d.notes && <Notice text={d.notes} />}
        {d.risk && isOpen(d) && <Notice tone="bad" text={`${tr('risk.title')} ${tr(`risk.${d.risk.reason}`)}`} />}
        {role === 'dispatcher' && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {d.driver != null ? (
              <Pressable accessibilityRole="button" accessibilityLabel={tr('person.open', { name: d.driver_name ?? '' })} onPress={() => router.push({ pathname: '/person/[id]', params: { id: String(d.driver) } })} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Avatar id={d.driver} name={d.driver_name ?? '?'} />
                <View style={{ flex: 1 }}>
                  <Text weight={700} numberOfLines={1}>{d.driver_name}</Text>
                  <Text size="small" tint={color.soft}>{tr('delivery.driver')}</Text>
                </View>
              </Pressable>
            ) : <Text tint={color.soft} style={{ flex: 1 }}>{`${tr('delivery.driver')}: ${tr('common.none')}`}</Text>}
            {d.driver != null && (
              <>
                <IconButton filled icon="message-text-outline" label={tr('nav.messages')} onPress={() => router.push({ pathname: '/chat/[id]', params: { id: `office-${d.driver}` } })} />
                <IconButton filled icon="phone" label={tr('call.voice')} onPress={() => void startCall(`office-${d.driver}`, false)} />
                <IconButton filled icon="video" label={tr('call.video')} onPress={() => void startCall(`office-${d.driver}`, true)} />
              </>
            )}
          </View>
        )}
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button kind="plain" icon="phone" label={tr('delivery.call')} style={{ flex: 1 }} onPress={() => void Linking.openURL(`tel:${d.customer_phone}`)} />
        <Button kind="plain" icon="directions" label={tr('delivery.navigate')} style={{ flex: 1 }} onPress={directions} />
      </View>
      {role === 'dispatcher' && <Doubt d={d} />}
      {role === 'driver' ? <DriverActions d={d} finish={asked.finish === '1'} /> : <DispatcherActions d={d} />}
      {d.rating != null && (
        <View style={{ gap: 4 }}>
          <Stars n={d.rating} />
          {!!d.rating_comment && <Text>{d.rating_comment}</Text>}
        </View>
      )}
      {d.has_photo && <Photo id={d.id} />}
      {!!d.events?.length && (
        <Section title={tr('delivery.history')}>
          <View style={{ borderLeftWidth: 2, borderColor: color.edge, paddingLeft: 16, gap: 14 }}>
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
      </View>
    </ScrollView>
  );
}

const FLAGS: Flag[] = ['not_received', 'wrong_code', 'no_code', 'fake_gps', 'far', 'late', 'no_place'];

/** What does not fit about a closed delivery, for a person to judge. */
function Doubt({ d }: { d: Delivery }) {
  const tr = useT();
  const color = useColors();
  const save = useSave();
  const found = FLAGS.filter((f) => d.flags?.[f]);
  if (d.door_code)
    return (
      <View style={{ backgroundColor: color.lanePale, borderRadius: 24, padding: 18, gap: 2 }}>
        <Text size="big" weight={800} selectable>{tr('code.office', { code: digits(d.door_code) })}</Text>
        <Text size="small">{tr('code.officeHint')}</Text>
      </View>
    );
  if (!found.length) return null;
  const done = () =>
    save.run(async () => {
      await api(`/api/deliveries/${d.id}/checked/`, { method: 'POST' });
      for (const key of ['deliveries', 'delivery', 'overview']) void cache.invalidateQueries({ queryKey: [key] });
    });
  const value = (f: Flag): Record<string, string> | undefined => (f === 'far' ? { d: distance(Number(d.flags!.far)) } : f === 'late' ? { h: digits(String(Math.round(Number(d.flags!.late) / 60))) } : undefined);
  return (
    <View style={{ backgroundColor: d.to_check ? color.redPale : color.card, borderRadius: 28, padding: 18, gap: 12 }}>
      {d.to_check && <Text size="big" weight={800}>{tr('check.title')}</Text>}
      {found.map((f) => (
        <View key={f} style={{ flexDirection: 'row', gap: 10 }}>
          <Icon name="alert-circle-outline" tint={d.to_check ? color.red : color.soft} />
          <Text weight={600} style={{ flex: 1 }}>{tr(`flag.${f}`, value(f))}</Text>
        </View>
      ))}
      {d.to_check ? (
        <>
          <Text size="small">{tr('check.text')}</Text>
          <Button icon="check" label={tr('check.done')} busy={save.busy} onPress={() => void done()} />
        </>
      ) : <Text size="small" tint={color.soft}>{tr('check.by', { name: d.checked_by_name ?? '' })}</Text>}
      {!!save.error && <Notice tone="bad" text={errorText(save.error)} />}
    </View>
  );
}

/** The door, and the vehicle on its way there. */
function DeliveryMap({ d, lat, lng }: { d: Delivery; lat: number; lng: number }) {
  const me = useSession((s) => s.user)!;
  const now = useMinute();
  const live = useLiveDrivers(useConnected(), me.role === 'dispatcher' && isOpen(d) && d.driver != null).data?.find((x) => x.driver === d.driver);
  const duty = useDuty((s) => s.duty);
  const photo = photoUrl(usePerson(d.driver)?.photo);
  const markers: Marker[] = [{ id: 'd', lat, lng, look: 'delivery' }];
  if (me.role === 'driver' && duty?.last && isOpen(d))
    markers.push({ id: 'v', lat: duty.last.lat, lng: duty.last.lng, look: 'driver', kind: duty.kind, photo, stale: now - duty.last.at > 120000 });
  else if (live?.lat != null && live.lng != null) markers.push({ id: 'v', lat: live.lat, lng: live.lng, look: 'driver', photo, ...driving(live, now) });
  const v = markers.find((m) => m.id === 'v');
  const way = useWay(isOpen(d) ? v : null, d, v?.kind).data;
  return <Map controls follow label={d.address} room={{ bottom: 30 }} path={v && way?.roads ? way.path : undefined} fitKey={`${lat},${lng},${markers.length}`} markers={markers} />;
}

function Photo({ id }: { id: number }) {
  const color = useColors();
  const tr = useT();
  const q = usePhoto(id, true);
  return (
    <Section title={tr('delivery.photoTitle')}>
      {q.data ? (
        <Image source={{ uri: q.data }} resizeMode="contain" accessibilityLabel={tr('delivery.photoTitle')} style={{ width: '100%', height: 320, borderRadius: 12, backgroundColor: color.map }} />
      ) : (
        <Blank loading={q.isPending} error={q.error} onRetry={q.refetch} />
      )}
    </Section>
  );
}

const REASONS: Key[] = ['reason.away', 'reason.phone', 'reason.address', 'reason.refused', 'reason.other'];

function DriverActions({ d, finish }: { d: Delivery; finish: boolean }) {
  const tr = useT();
  const [asking, setAsking] = useState(false);
  const [finishing, setFinishing] = useState(finish && d.status === 'on_the_way');
  const [recipient, setRecipient] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [paid, setPaid] = useState(d.cod_amount.replace(/\.00$/, ''));
  const [why, setWhy] = useState('');
  const [denied, setDenied] = useState(false);
  const needsCode = useSession((s) => s.user?.ask_code);
  const [code, setCode] = useState('');
  const [noCode, setNoCode] = useState(false);
  const [left, setLeft] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  if (d.status !== 'assigned' && d.status !== 'on_the_way') return null;
  const cash = Number(d.cod_amount) > 0;
  const got = Number(paid.replace(/[,\s]/g, '') || NaN);
  const full = got === Number(d.cod_amount);
  const settled = !cash || (Number.isFinite(got) && got >= 0 && (full || !!why.trim()));
  const proven = !needsCode || (noCode ? !!photo : code.trim().length === 4);

  async function mark(status: 'on_the_way' | 'delivered' | 'failed', note = '') {
    setBusy(true);
    try {
      if (status === 'delivered' && needsCode && !noCode) {
        // Without a signal the server checks it later.
        const answer = await api<{ ok: boolean; left: number }>(`/api/deliveries/${d.id}/code/`, { method: 'POST', body: { code: code.trim() } }).catch(() => null);
        if (answer && !answer.ok) {
          setLeft(answer.left);
          setCode('');
          if (!answer.left) setNoCode(true);
          return;
        }
      }
      await markDelivery(d, status, note, recipient.trim(), photo, status === 'delivered' ? { ...(cash && { cash: got.toFixed(2), cash_note: full ? '' : why.trim() }), ...(needsCode && !noCode && { code: code.trim() }) } : undefined);
      if (status !== 'on_the_way') goBack();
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
  const deliveredLabel = cash ? tr('delivery.doneCash', { amount: money(Number.isFinite(got) ? got : 0) }) : tr('delivery.done');
  const snap = async () => {
    const p = await takePhoto().catch(() => null);
    setDenied(p === 'denied');
    if (p && p !== 'denied') setPhoto(p);
  };
  if (finishing)
    return (
      <Section title={tr('delivery.finish')}>
        {cash && (
          <View style={{ gap: 10 }}>
            <Field label={tr('delivery.paidHow', { amount: money(d.cod_amount) })} value={paid} onChangeText={setPaid} keyboardType="decimal-pad" style={{ fontSize: 24, minHeight: 62 }} />
            {!full && <Field label={tr('delivery.paidWhy')} value={why} onChangeText={setWhy} maxLength={255} />}
          </View>
        )}
        {needsCode && (noCode ? (
          <>
            <Notice text={tr('code.noneText')} />
            {left !== 0 && <Button kind="plain" label={tr('code.have')} disabled={busy} onPress={() => setNoCode(false)} />}
          </>
        ) : (
          <View style={{ gap: 10 }}>
            <Field label={tr('code.ask')} hint={tr('code.askHint')} value={code} onChangeText={setCode} error={left != null ? tr('code.wrong', { n: digits(String(left)) }) : undefined} keyboardType="number-pad" maxLength={4} style={{ fontSize: 28, minHeight: 62, letterSpacing: 8 }} />
            <Button kind="plain" label={tr('code.none')} disabled={busy} onPress={() => setNoCode(true)} />
          </View>
        ))}
        <Field label={tr('delivery.recipient')} hint={tr('delivery.recipientHint')} value={recipient} onChangeText={setRecipient} maxLength={120} />
        {photo && <Image source={{ uri: `data:image/jpeg;base64,${photo}` }} accessibilityLabel={tr('delivery.photoHave')} style={{ height: 180, borderRadius: 12 }} />}
        {denied && <Notice tone="bad" text={tr('delivery.photoDenied')} />}
        <Button kind="plain" icon="camera-outline" label={tr(photo ? 'delivery.photoAgain' : 'delivery.photo')} disabled={busy} onPress={() => void snap()} />
        <Button icon="check" label={deliveredLabel} busy={busy} disabled={!settled || !proven} onPress={() => void mark('delivered')} />
        <Button kind="plain" icon="arrow-left" label={tr('common.back')} disabled={busy} onPress={() => setFinishing(false)} />
      </Section>
    );
  return (
    <View style={{ gap: 10 }}>
      {d.status === 'assigned' ? (
        <Button kind="lane" icon="truck-fast-outline" label={tr('delivery.start')} busy={busy} onPress={() => void mark('on_the_way')} />
      ) : (
        <Button icon="check" label={tr('delivery.done')} onPress={() => setFinishing(true)} />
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
        void cache.invalidateQueries({ queryKey: ['overview'] });
      }
    });

  if (choosing)
    return (
      <Section title={tr('delivery.assign')}>
        {drivers.data ? (
          <DriverPick drivers={drivers.data.filter((x) => x.is_active && (x.id !== d.driver || d.status === 'failed'))} value={null} disabled={save.busy} onChange={(id) => void act('assign', { driver: id })} />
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
        <Button kind="plain" icon="pencil-outline" label={tr('delivery.edit')} onPress={() => router.push({ pathname: '/delivery/edit', params: { id: String(d.id) } })} />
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
