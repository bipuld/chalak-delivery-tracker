import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { goBack } from '@/lib/back';
import { Form, useSave } from '@/components/Form';
import { Button, Field, Notice, Section, Text, Toggle, errorText } from '@/components/ui';
import { api } from '@/lib/api';
import { digits, useT } from '@/lib/i18n';
import { cache, useAuthOptions, useDrivers } from '@/lib/queries';
import { useColors } from '@/lib/theme';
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
  const color = useColors();
  const byMail = useAuthOptions().data?.email;
  const [name, setName] = useState(driver?.name ?? '');
  const [phone, setPhone] = useState(driver?.phone ?? '');
  const [email, setEmail] = useState(driver?.email ?? '');
  const [password, setPassword] = useState('');
  const [active, setActive] = useState(driver?.is_active ?? true);

  const go = () =>
    save.run(async () => {
      await api(driver ? `/api/drivers/${driver.id}/` : '/api/drivers/', {
        method: driver ? 'PATCH' : 'POST',
        body: { name: name.trim(), phone: phone.trim(), ...(!(byMail && driver?.email_verified) && { email: email.trim() }), is_active: active, ...(password && { password }) },
      });
      await cache.invalidateQueries({ queryKey: ['drivers'] });
      goBack();
    });

  return (
    <Form save={save} label={tr('common.save')} onSave={go} ready={!!(name.trim() && phone && (driver || (password && email.includes('@'))))} fields={['name', 'phone', 'email', 'password']}>
      <Stack.Screen options={{ title: tr(driver ? 'team.editDriver' : 'team.addDriver') }} />
      <Field label={tr('team.name')} value={name} onChangeText={setName} error={save.field('name')} />
      <Field label={tr('team.phone')} value={phone} onChangeText={setPhone} error={save.field('phone')} hint={tr('team.phoneHint')} keyboardType="phone-pad" />
      {byMail && driver?.email_verified ? <Text tint={color.soft}>{`${driver.email}, ${tr('email.byDriver')}`}</Text> : <Field label={tr('team.email')} value={email} onChangeText={setEmail} error={save.field('email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />}
      {!byMail && <Field
        label={tr(driver ? 'team.newPassword' : 'team.password')} value={password} onChangeText={setPassword} error={save.field('password')}
        hint={tr(driver ? 'team.passwordKeep' : 'register.hint')} autoCapitalize="none" autoCorrect={false} autoComplete="off"
      />}
      {driver?.is_active && !(byMail && driver.email_verified) && <ResetCode id={driver.id} name={driver.name} />}
      {driver && <Toggle label={tr('team.active')} value={active} onChange={setActive} />}
    </Form>
  );
}

/** For a driver who forgot the password: read this code to them, face to face or in a call you made. */
function ResetCode({ id, name }: { id: number; name: string }) {
  const tr = useT();
  const save = useSave();
  const [code, setCode] = useState('');
  const go = () => save.run(async () => setCode((await api<{ code: string }>(`/api/drivers/${id}/reset-code/`, { method: 'POST' })).code));
  return (
    <Section title={tr('forgot.title')}>
      {code ? (
        <View style={{ gap: 6 }}>
          <Text weight={800} selectable style={{ fontSize: 40, lineHeight: 54, letterSpacing: 6 }}>{digits(code)}</Text>
          <Text>{tr('forgot.tell', { name })}</Text>
        </View>
      ) : (
        <Button kind="plain" icon="lock-reset" label={tr('forgot.make')} busy={save.busy} onPress={go} />
      )}
      {!!save.error && <Notice tone="bad" text={errorText(save.error)} />}
    </Section>
  );
}
