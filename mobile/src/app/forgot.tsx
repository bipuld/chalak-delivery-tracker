import { useState } from 'react';

import { Form, useSave } from '@/components/Form';
import { Blank, Field, Notice, PasswordField, Text, color } from '@/components/ui';
import { api, startSession } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useSmsReset } from '@/lib/queries';
import type { User } from '@/lib/types';

export default function Forgot() {
  const tr = useT();
  const save = useSave();
  const sms = useSmsReset();
  const [typed, setTyped] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');

  const send = () =>
    save.run(async () => {
      const phone = typed.replace(/[\s-]/g, '');
      await api('/api/auth/forgot/', { method: 'POST', auth: false, body: { phone } });
      setSentTo(phone);
    });
  const reset = () =>
    save.run(async () => {
      await startSession(
        await api<{ access: string; refresh: string; user: User }>('/api/auth/reset/', {
          method: 'POST', auth: false, body: { phone: sentTo, code: code.trim(), password },
        }),
      );
    });

  if (!sms.data) return <Blank loading={sms.isPending} error={sms.error} onRetry={sms.refetch} />;
  if (!sms.data.sms_reset) return <Blank loading={false} text={tr('forgot.none')} />;
  if (!sentTo)
    return (
      <Form save={save} label={tr('forgot.send')} onSave={send} ready={!!typed.trim()} fields={['phone']}>
        <Text tint={color.soft}>{tr('forgot.intro')}</Text>
        <Field label={tr('login.phone')} value={typed} onChangeText={setTyped} error={save.field('phone')} keyboardType="phone-pad" autoComplete="tel" autoFocus />
      </Form>
    );
  return (
    <Form save={save} label={tr('forgot.go')} onSave={reset} ready={code.trim().length === 6 && !!password} fields={['code', 'password']}>
      <Notice text={tr('forgot.sent', { phone: sentTo })} />
      <Field label={tr('forgot.code')} value={code} onChangeText={setCode} error={save.field('code')} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={6} autoFocus />
      <PasswordField label={tr('forgot.new')} value={password} onChangeText={setPassword} error={save.field('password')} hint={tr('register.hint')} autoComplete="new-password" />
    </Form>
  );
}
