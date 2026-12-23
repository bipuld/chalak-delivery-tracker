import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Form, useSave } from '@/components/Form';
import { Map } from '@/components/Map';
import { Button, Choice, Field, Text, color } from '@/components/ui';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { cache, useDrivers } from '@/lib/queries';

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
