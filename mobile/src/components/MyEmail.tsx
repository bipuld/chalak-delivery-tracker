import { useState } from 'react';
import { View } from 'react-native';

import { api, useSession } from '@/lib/api';
import { useCodeSent, type CodeTicket } from '@/lib/codeSent';
import { useT } from '@/lib/i18n';
import type { User } from '@/lib/types';
import { useColors } from '@/lib/theme';
import { CodeField, waitText } from './Code';
import { useSave } from './Form';
import { Button, Field, Icon, Notice, PasswordField, Text, errorText } from './ui';

/** One's email address. It counts after a code from it, because it can reset the password. */
export function MyEmail({ onDone, first = false }: { onDone: (u: User) => Promise<void>; first?: boolean }) {
  const tr = useT();
  const color = useColors();
  const save = useSave();
  const user = useSession((s) => s.user)!;
  const [open, setOpen] = useState(first);
  const [email, setEmail] = useState(user.email ?? '');
  const [password, setPassword] = useState('');
  const [sent, setSent] = useState('');
  const [code, setCode] = useState('');
  const [ticket, setTicket] = useState<string>();
  const [failed, setFailed] = useState(false);
  useCodeSent(ticket, () => { setTicket(undefined); setSent(''); setFailed(true); });
  // The password stays until the code is right, because a new code asks for it too.
  const post = async (to: string) => setTicket((await api<CodeTicket>('/api/me/email/', { method: 'POST', body: { email: to, password } })).ticket);
  const send = () => save.run(async () => { const to = email.trim().toLowerCase(); setFailed(false); setCode(''); await post(to); setSent(to); });
  const check = () => save.run(async () => { await onDone(await api<User>('/api/me/email/', { method: 'PUT', body: { email: sent, email_code: code.trim() } })); setTicket(undefined); setSent(''); setCode(''); setPassword(''); setOpen(false); });
  const shown = ['email', 'password', 'email_code'].some((f) => save.field(f));
  return (
    <View style={{ gap: 10 }}>
      {!first && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Icon name="email-outline" tint={color.soft} />
        <View style={{ flex: 1 }}>
          <Text weight={600} numberOfLines={1}>{user.email || tr('email.none')}</Text>
          <Text size="small" weight={600} tint={user.email_verified ? color.green : color.soft}>{tr(user.email_verified ? 'email.proven' : 'email.why')}</Text>
        </View>
      </View>}
      {!open ? <Button kind="plain" icon="email-check-outline" label={tr(user.email_verified ? 'email.change' : 'email.prove')} onPress={() => setOpen(true)} />
        : sent ? (
          <>
            <Notice text={tr('email.sent', { email: sent })} />
            <CodeField value={code} onChange={setCode} error={save.field('email_code')} again={() => post(sent)} />
            <Button label={tr('totp.confirm')} busy={save.busy} disabled={code.trim().length !== 6} onPress={check} />
            <Button kind="plain" label={tr('common.back')} disabled={save.busy} onPress={() => { setTicket(undefined); setSent(''); setPassword(''); }} />
          </>
        ) : (
          <>
            <Field label={tr('invite.email')} value={email} onChangeText={setEmail} error={waitText(save.error) ?? save.field('email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
            <PasswordField label={tr('account.old')} value={password} onChangeText={setPassword} error={save.field('password')} autoComplete="current-password" />
            <Button label={tr('forgot.send')} busy={save.busy} disabled={!email.includes('@') || !password} onPress={send} />
          </>
        )}
      {failed && !sent && <Notice tone="bad" text={tr('email.failed')} />}
      {!!save.error && !shown && <Notice tone="bad" text={errorText(save.error)} />}
    </View>
  );
}
