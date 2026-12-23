import { useState } from 'react';

import { Form, useSave } from '@/components/Form';
import { Field, PasswordField } from '@/components/ui';
import { api, startSession } from '@/lib/api';
import { useLang, useT } from '@/lib/i18n';
import type { User } from '@/lib/types';

export default function Register() {
  const tr = useT();
  const language = useLang((s) => s.lang);
  const save = useSave();
  const [company, setCompany] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');

  const go = () =>
    save.run(async () => {
      await startSession(
        await api<{ access: string; refresh: string; user: User }>('/api/auth/register/', {
          method: 'POST', auth: false,
          body: { company_name: company.trim(), name: name.trim(), phone: phone.replace(/[\s-]/g, ''), password, language },
        }),
      );
    });

  return (
    <Form save={save} label={tr('register.go')} onSave={go} ready={!!(company.trim() && name.trim() && phone && password)} fields={['company_name', 'name', 'phone', 'password']}>
      <Field label={tr('register.company')} value={company} onChangeText={setCompany} error={save.field('company_name')} autoComplete="organization" />
      <Field label={tr('register.name')} value={name} onChangeText={setName} error={save.field('name')} autoComplete="name" />
      <Field label={tr('login.phone')} value={phone} onChangeText={setPhone} error={save.field('phone')} keyboardType="phone-pad" autoComplete="tel" />
      <PasswordField label={tr('login.password')} value={password} onChangeText={setPassword} error={save.field('password')} hint={tr('register.hint')} autoComplete="new-password" />
    </Form>
  );
}
