import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { Form, useSave } from '@/components/Form';
import { Field, Toggle } from '@/components/ui';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { cache, useDrivers } from '@/lib/queries';
import type { Driver } from '@/lib/types';

export default function DriverForm() {
  const id = Number(useLocalSearchParams<{ id?: string }>().id ?? 0);
  const driver = useDrivers().data?.find((d) => d.id === id);
  if (id && !driver) return null;
  return <Inner driver={driver} />;
}

function Inner({ driver }: { driver?: Driver }) {
  const tr = useT();
  const save = useSave();
  const [name, setName] = useState(driver?.name ?? '');
  const [phone, setPhone] = useState(driver?.phone ?? '');
  const [password, setPassword] = useState('');
  const [active, setActive] = useState(driver?.is_active ?? true);

  const go = () =>
    save.run(async () => {
      await api(driver ? `/api/drivers/${driver.id}/` : '/api/drivers/', {
        method: driver ? 'PATCH' : 'POST',
        body: { name: name.trim(), phone: phone.replace(/[\s-]/g, ''), is_active: active, ...(password && { password }) },
      });
      await cache.invalidateQueries({ queryKey: ['drivers'] });
      router.back();
    });

  return (
    <Form save={save} label={tr('common.save')} onSave={go} ready={!!(name.trim() && phone && (driver || password))} fields={['name', 'phone', 'password']}>
      <Stack.Screen options={{ title: tr(driver ? 'team.editDriver' : 'team.addDriver') }} />
      <Field label={tr('team.name')} value={name} onChangeText={setName} error={save.field('name')} />
      <Field label={tr('team.phone')} value={phone} onChangeText={setPhone} error={save.field('phone')} keyboardType="phone-pad" />
      <Field
        label={tr(driver ? 'team.newPassword' : 'team.password')} value={password} onChangeText={setPassword} error={save.field('password')}
        hint={tr(driver ? 'team.passwordKeep' : 'register.hint')} autoCapitalize="none" autoCorrect={false} autoComplete="off"
      />
      {driver && <Toggle label={tr('team.active')} value={active} onChange={setActive} />}
    </Form>
  );
}
