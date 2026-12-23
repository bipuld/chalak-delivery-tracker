import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Form, useSave } from '@/components/Form';
import { Map } from '@/components/Map';
import { Button, Choice, Field, Notice, Text, color, errorText } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { cache, useAI, useDrivers } from '@/lib/queries';
import type { MessageDraft } from '@/lib/types';

export default function NewDelivery() {
  const tr = useT();
  const save = useSave();
  const drivers = useDrivers();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [cash, setCash] = useState('');
  const [notes, setNotes] = useState('');
  const [driver, setDriver] = useState<number | null>(null);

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
      await api('/api/deliveries/', {
        method: 'POST',
        body: {
          customer_name: name.trim(), customer_phone: phone.replace(/[\s-]/g, ''), address: address.trim(),
          notes: notes.trim(), cod_amount: cash.replace(/,/g, '').trim() || '0', driver, ...(pin ?? {}),
        },
      });
      void cache.invalidateQueries({ queryKey: ['deliveries'] });
      router.back();
    });

  return (
    <Form
      save={save} label={tr('common.save')} onSave={go} ready={!!(name.trim() && phone && address.trim())}
      fields={['customer_name', 'customer_phone', 'address', 'cod_amount', 'notes']}
    >
      {canRead && (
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
      <Field label={tr('delivery.address')} value={address} onChangeText={setAddress} error={save.field('address')} />
      <View style={{ gap: 4 }}>
        <Text size="small" weight={600}>{tr('delivery.pin')}</Text>
        <Text size="small" tint={color.soft}>{tr('delivery.pinHint')}</Text>
        <View style={{ height: 240, borderRadius: 10, overflow: 'hidden' }}>
          <Map
            label={tr('delivery.pin')} fitKey="" onPress={(lat, lng) => setPin({ lat, lng })}
            markers={pin ? [{ id: 'pin', ...pin, look: 'delivery' }] : []}
          />
        </View>
        {pin && <Button kind="plain" label={tr('delivery.pinClear')} onPress={() => setPin(null)} />}
      </View>
      <Field label={tr('delivery.cash')} value={cash} onChangeText={setCash} error={save.field('cod_amount')} keyboardType="decimal-pad" placeholder="0" />
      <Field label={tr('delivery.notes')} value={notes} onChangeText={setNotes} error={save.field('notes')} multiline maxLength={1000} />
      <View style={{ gap: 6 }}>
        <Text size="small" weight={600}>{tr('delivery.driver')}</Text>
        <Choice<number | null>
          value={driver} onChange={setDriver}
          options={[
            { value: null, label: tr('delivery.later') },
            ...(drivers.data ?? []).filter((d) => d.is_active).map((d) => ({ value: d.id, label: d.name })),
          ]}
        />
      </View>
    </Form>
  );
}
