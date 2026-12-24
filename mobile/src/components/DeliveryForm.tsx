import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { goBack } from '@/lib/back';
import { Form, useSave } from './Form';
import { DriverPick } from './DriverPick';
import { Map } from './Map';
import { phoneText } from '@/lib/region';
import { useDraft } from './Ask';
import { PlaceSearch } from './PlaceSearch';
import type { MapState } from './mapPage';
import { Button, Choice, Field, Notice, Text, Toggle, errorText, useStyles } from './ui';
import { ApiError, api } from '@/lib/api';
import { day, isoDay, useT } from '@/lib/i18n';
import { cache, useAI, useCustomers, useDrivers } from '@/lib/queries';
import type { Delivery, MessageDraft } from '@/lib/types';
import { useColors } from '@/lib/theme';

/** Makes a new delivery, or changes `old`. */
export function DeliveryForm({ old }: { old?: Delivery }) {
  const color = useColors();
  const styles = useStyles();
  const tr = useT();
  const save = useSave();
  const drivers = useDrivers();
  // The assistant may have filled the form in.
  const [draft] = useState(() => (old ? null : useDraft.getState().draft));
  useEffect(() => useDraft.setState({ draft: null }), []);
  const [name, setName] = useState(old?.customer_name ?? draft?.customer_name ?? '');
  const [phone, setPhone] = useState(old?.customer_phone ?? draft?.customer_phone ?? '');
  const [address, setAddress] = useState(old?.address ?? draft?.address ?? '');
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(old?.lat != null && old.lng != null ? { lat: old.lat, lng: old.lng } : null);
  const [view, setView] = useState<MapState['view']>(null);
  const [cash, setCash] = useState(Number(old?.cod_amount) ? old!.cod_amount.replace(/\.00$/, '') : (draft?.cod_amount.replace(/\.00$/, '') ?? ''));
  const [notes, setNotes] = useState(old?.notes ?? draft?.notes ?? '');
  const [driver, setDriver] = useState<number | null>(null);
  const [urgent, setUrgent] = useState(old?.urgent ?? false);
  const [date, setDate] = useState<string | null>(old?.scheduled_for ?? null);
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSearch(old ? '' : (phone.length >= 5 ? phone : name).trim()), 300);
    return () => clearTimeout(timer);
  }, [name, phone, old]);
  const earlier = (useCustomers(search).data ?? []).filter((c) => c.customer_phone !== phone).slice(0, 3);
  const days = Array.from({ length: 7 }, (_, i) => isoDay(-i));
  if (date && !days.includes(date)) days.unshift(date);

  const canRead = useAI().data?.read_message;
  const reading = useSave();
  const [message, setMessage] = useState('');
  const [filled, setFilled] = useState(false);

  const read = () =>
    reading.run(async () => {
      setFilled(false);
      const d = await api<MessageDraft>('/api/ai/read-message/', { method: 'POST', body: { text: message.trim() } });
      // Keep what was typed by hand when the message says nothing about it.
      if (d.customer_name) setName(d.customer_name);
      if (d.customer_phone) setPhone(d.customer_phone);
      if (d.address) setAddress(d.address);
      if (d.cod_amount) setCash(d.cod_amount.replace(/\.00$/, ''));
      if (d.notes) setNotes(d.notes);
      setFilled(true);
    });

  const go = () =>
    save.run(async () => {
      await api(old ? `/api/deliveries/${old.id}/` : '/api/deliveries/', {
        method: old ? 'PATCH' : 'POST',
        body: {
          customer_name: name.trim(), customer_phone: phone.trim(), address: address.trim(),
          notes: notes.trim(), cod_amount: cash.replace(/,/g, '').trim() || '0', urgent, scheduled_for: date,
          lat: pin?.lat ?? null, lng: pin?.lng ?? null, ...(old ? {} : { driver }),
        },
      });
      for (const key of ['deliveries', 'delivery', 'overview']) void cache.invalidateQueries({ queryKey: [key] });
      goBack();
    });

  return (
    <Form
      save={save} label={tr('common.save')} onSave={go} ready={!!(name.trim() && phone && address.trim())}
      fields={['customer_name', 'customer_phone', 'address', 'cod_amount', 'notes']}
    >
      {canRead && !old && (
        <View style={{ gap: 10 }}>
          <Field label={tr('ai.title')} hint={tr('ai.hint')} value={message} onChangeText={setMessage} multiline maxLength={2000} />
          {!!reading.error && (
            <Notice tone="bad" text={reading.error instanceof ApiError && reading.error.status >= 500 ? tr('ai.failed') : errorText(reading.error)} />
          )}
          {filled && <Notice text={tr('ai.check')} />}
          <Button kind="plain" icon="auto-fix" label={tr('ai.go')} busy={reading.busy} disabled={!message.trim()} onPress={read} />
        </View>
      )}
      <Field label={tr('delivery.customer')} value={name} onChangeText={setName} error={save.field('customer_name')} />
      <Field label={tr('delivery.phone')} value={phone} onChangeText={setPhone} error={save.field('customer_phone')} keyboardType="phone-pad" />
      {earlier.length > 0 && (
        <View style={{ gap: 6 }}>
          <Text size="small" tint={color.soft}>{tr('delivery.earlier')}</Text>
          <View style={styles.card}>
            {earlier.map((c) => (
              <Pressable
                key={c.customer_phone} accessibilityRole="button" style={{ padding: 12, borderBottomWidth: 1, borderColor: color.line }}
                onPress={() => {
                  setName(c.customer_name);
                  setPhone(c.customer_phone);
                  setAddress(c.address);
                  if (c.lat != null && c.lng != null) setPin({ lat: c.lat, lng: c.lng });
                }}
              >
                <Text weight={600}>{c.customer_name}</Text>
                <Text size="small" tint={color.soft}>{`${phoneText(c.customer_phone)}, ${c.address}`}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}
      <Field label={tr('delivery.address')} value={address} onChangeText={setAddress} error={save.field('address')} />
      <View style={{ gap: 4 }}>
        <Text size="small" weight={600}>{tr('delivery.pin')}</Text>
        <Text size="small" tint={color.soft}>{tr('delivery.pinHint')}</Text>
        <PlaceSearch
          onPlace={(p) => {
            setPin({ lat: p.lat, lng: p.lng });
            setView({ lat: p.lat, lng: p.lng, zoom: Math.max(p.zoom, 13), key: `${p.lat},${p.lng}` });
            if (!address.trim()) setAddress([p.name, p.area].filter(Boolean).join(', '));
          }}
        />
        <View style={{ height: 320, borderRadius: 28, overflow: 'hidden' }}>
          <Map
            controls view={view} label={tr('delivery.pin')} fitKey={old?.lat != null ? 'old' : ''} onPress={(lat, lng) => setPin({ lat, lng })}
            markers={pin ? [{ id: 'pin', ...pin, look: 'delivery' }] : []}
          />
        </View>
        {pin && <Button kind="plain" label={tr('delivery.pinClear')} onPress={() => setPin(null)} />}
      </View>
      <Field label={tr('delivery.cash')} value={cash} onChangeText={setCash} error={save.field('cod_amount')} keyboardType="decimal-pad" placeholder="0" />
      <Field label={tr('delivery.notes')} value={notes} onChangeText={setNotes} error={save.field('notes')} multiline maxLength={1000} />
      <View style={{ gap: 6 }}>
        <Text size="small" weight={600}>{tr('delivery.when')}</Text>
        <Choice<string | null>
          value={date} onChange={setDate}
          options={[
            { value: null, label: tr('delivery.anyDay') },
            ...days.map((d) => ({
              value: d, label: d === isoDay() ? tr('delivery.today') : d === isoDay(-1) ? tr('delivery.tomorrow') : day(`${d}T12:00:00`),
            })),
          ]}
        />
      </View>
      <Toggle label={tr('delivery.urgent')} value={urgent} onChange={setUrgent} />
      {!old && <View style={{ gap: 6 }}>
        <Text size="small" weight={600}>{tr('delivery.driver')}</Text>
        <DriverPick drivers={(drivers.data ?? []).filter((d) => d.is_active)} value={driver} onChange={setDriver} none={tr('delivery.later')} />
      </View>}
    </Form>
  );
}
