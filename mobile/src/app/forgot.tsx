import { useState } from 'react';

import { Form, useSave } from '@/components/Form';
import { Blank, Field, Notice, PasswordField, Text } from '@/components/ui';
import { account, api, startSession } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useAuthOptions } from '@/lib/queries';
import type { User } from '@/lib/types';
import { useColors } from '@/lib/theme';

export default function Forgot() {
  const color = useColors();
  const tr = useT();
  const save = useSave();
  const sms = useAuthOptions();
  const [typed, setTyped] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');

  const send = () =>
    save.run(async () => {
      const phone = account(typed);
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
  if (!sentTo)
    return (
      <Form save={save} label={tr(sms.data.email || sms.data.sms_reset ? 'forgot.send' : 'forgot.next')} onSave={send} ready={!!typed.trim()} fields={['phone']}>
        <Text tint={color.soft}>{tr(sms.data.email ? 'forgot.introMail' : sms.data.sms_reset ? 'forgot.intro' : 'forgot.introApp')}</Text>
        <Field label={tr('login.account')} value={typed} onChangeText={setTyped} error={save.field('phone')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="username" autoFocus />
      </Form>
    );
  return (
    <Form save={save} label={tr('forgot.go')} onSave={reset} ready={code.trim().length === 6 && !!password} fields={['code', 'password']}>
      <Notice text={sms.data.email ? tr('forgot.sentMail') : sms.data.sms_reset ? tr('forgot.sent', { phone: sentTo }) : tr('forgot.driver')} />
      <Text tint={color.soft}>{tr('forgot.app')}</Text>
      <Field label={tr('forgot.code')} value={code} onChangeText={setCode} error={save.field('code')} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={6} autoFocus />
      <PasswordField label={tr('forgot.new')} value={password} onChangeText={setPassword} error={save.field('password')} hint={tr('register.hint')} autoComplete="new-password" />
    </Form>
  );
}
