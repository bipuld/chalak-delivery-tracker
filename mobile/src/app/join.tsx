import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, ScrollView } from 'react-native';

import { Form, useSave } from '@/components/Form';
import { Blank, Button, Field, Notice, PasswordField, Text, useStyles } from '@/components/ui';
import { api, startSession, useSession } from '@/lib/api';
import { setLang, useLang, useT } from '@/lib/i18n';
import { signOut } from '@/lib/queries';
import { setCountry } from '@/lib/region';
import { useColors } from '@/lib/theme';
import type { Lang, Role, User } from '@/lib/types';

interface Letter { company: string; country: string; name: string; email: string; phone: string; role: Role; language: Lang }

/** Opened from the invitation email. The secret of the link is after the #, so no server writes it down. */
export default function Join() {
  const tr = useT();
  const color = useColors();
  const styles = useStyles();
  const user = useSession((s) => s.user);
  const language = useLang((s) => s.lang);
  const save = useSave();
  const [token] = useState(() => (Platform.OS === 'web' ? window.location.hash.slice(1) : ''));
  const [letter, setLetter] = useState<Letter | null>(null);
  const [dead, setDead] = useState(!token);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  useEffect(() => {
    if (!token) return;
    api<Letter>('/api/auth/invitation/', { method: 'POST', auth: false, body: { token } }).then((x) => {
      setLetter(x);
      setName(x.name);
      setPhone(x.phone);
      if (!user) {
        setLang(x.language);
        setCountry(x.country);
      }
    }, () => setDead(true));
  }, [token]);

  const go = () =>
    save.run(async () => {
      const made = await api<{ access: string; refresh: string; user: User }>('/api/auth/join/', { method: 'POST', auth: false, body: { token, name: name.trim(), phone: phone.trim(), password, language } });
      window.history.replaceState(null, '', '/');
      await startSession(made);
      router.replace('/');
    });

  if (dead)
    return (
      <ScrollView contentContainerStyle={styles.page}>
        <Notice tone="bad" text={tr('join.dead')} />
        <Button kind="plain" label={tr('common.close')} onPress={() => router.replace('/')} />
      </ScrollView>
    );
  if (!letter) return <Blank loading />;
  if (user)
    return (
      <ScrollView contentContainerStyle={styles.page}>
        <Notice text={tr('join.other', { name: user.name })} />
        <Button label={tr('settings.signOut')} onPress={() => void signOut()} />
      </ScrollView>
    );
  return (
    <Form save={save} label={tr('join.go')} onSave={go} ready={!!(name.trim() && phone.trim() && password)} fields={['name', 'phone', 'password']}>
      <Text size="title" weight={800}>{tr('join.title', { company: letter.company })}</Text>
      <Text tint={color.soft}>{`${tr(`settings.role.${letter.role}`)}, ${letter.email}`}</Text>
      <Field label={tr('register.name')} value={name} onChangeText={setName} error={save.field('name')} autoComplete="name" />
      <Field label={tr('login.phone')} hint={tr('join.phone')} value={phone} onChangeText={setPhone} error={save.field('phone')} keyboardType="phone-pad" autoComplete="tel" />
      <PasswordField label={tr('login.password')} hint={tr('register.hint')} value={password} onChangeText={setPassword} error={save.field('password')} autoComplete="new-password" />
    </Form>
  );
}
