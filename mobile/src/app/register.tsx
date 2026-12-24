import { useState } from 'react';

import { Form, useSave } from '@/components/Form';
import { Picker } from '@/components/Picker';
import { useAuthOptions } from '@/lib/queries';
import { Button, Field, Notice, PasswordField } from '@/components/ui';
import { api, startSession } from '@/lib/api';
import { useCodeSent, type CodeTicket } from '@/lib/codeSent';
import { useLang, useT } from '@/lib/i18n';
import { COUNTRIES, myZone, setCountry, useRegion } from '@/lib/region';
import type { User } from '@/lib/types';

export default function Register() {
  const tr = useT();
  const language = useLang((s) => s.lang);
  const save = useSave();
  const here = useRegion();
  const [company, setCompany] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');

  const byMail = useAuthOptions().data?.email;
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState('');
  const [code, setCode] = useState('');
  const [ticket, setTicket] = useState<string>();
  const [failed, setFailed] = useState(false);
  useCodeSent(ticket, () => { setTicket(undefined); setSent(''); setFailed(true); });
  const address = email.trim().toLowerCase();
  // First the code to the email address, then the company.
  const ask = byMail && sent !== address;
  const send = () =>
    save.run(async () => {
      setFailed(false);
      const r = await api<CodeTicket | undefined>('/api/auth/register/code/', { method: 'POST', auth: false, body: { email: address, language } });
      setTicket(r?.ticket);
      setCode('');
      setSent(address);
    });
  const go = () =>
    save.run(async () => {
      await startSession(
        await api<{ access: string; refresh: string; user: User }>('/api/auth/register/', {
          method: 'POST', auth: false,
          body: { company_name: company.trim(), name: name.trim(), phone: phone.trim(), password, language, email: address, ...(byMail && { email_code: code.trim() }), country: here.code, time_zone: here.zones.includes(myZone()) ? myZone() : here.zones[0] },
        }),
      );
    });

  return (
    <Form save={save} label={tr(ask ? 'forgot.send' : 'register.go')} onSave={ask ? send : go} ready={!!(company.trim() && name.trim() && phone && password && address.includes('@')) && (!byMail || ask || code.trim().length === 6)} fields={['company_name', 'name', 'phone', 'password', 'email', 'email_code']}>
      <Picker label={tr('country.title')} hint={tr('country.hint')} value={here.code} onChange={setCountry} options={COUNTRIES} />
      <Field label={tr('register.company')} value={company} onChangeText={setCompany} error={save.field('company_name')} autoComplete="organization" />
      <Field label={tr('register.name')} value={name} onChangeText={setName} error={save.field('name')} autoComplete="name" />
      <Field label={tr('invite.email')} hint={byMail ? tr('register.emailHint') : undefined} value={email} onChangeText={setEmail} error={save.field('email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" />
      <Field label={tr('login.phone')} value={phone} onChangeText={setPhone} error={save.field('phone')} keyboardType="phone-pad" autoComplete="tel" placeholder={here.example} />
      <PasswordField label={tr('login.password')} value={password} onChangeText={setPassword} error={save.field('password')} hint={tr('register.hint')} autoComplete="new-password" />
      {failed && ask && <Notice tone="bad" text={tr('email.failed')} />}
      {byMail && !ask && (
        <>
          <Notice text={tr('email.sent', { email: sent })} />
          <Field label={tr('forgot.code')} value={code} onChangeText={setCode} error={save.field('email_code')} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={6} autoFocus />
          <Button kind="plain" label={tr('invite.again')} onPress={() => void send()} />
        </>
      )}
    </Form>
  );
}
