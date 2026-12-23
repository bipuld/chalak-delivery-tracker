import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { useSave } from '@/components/Form';
import { Button, Choice, Field, Notice, PasswordField, Section, Text, Toggle, color, confirm, errorText, styles } from '@/components/ui';
import { api, setUser, startSession, useSession } from '@/lib/api';
import { setLang, useLang, useT } from '@/lib/i18n';
import { canLock, setLock, useLock } from '@/lib/lock';
import { cache, signOut } from '@/lib/queries';
import { useDuty } from '@/lib/tracking';
import type { Lang, User } from '@/lib/types';

export default function Settings() {
  const tr = useT();
  const user = useSession((s) => s.user);
  const lang = useLang((s) => s.lang);
  const duty = useDuty((s) => s.duty);
  const [busy, setBusy] = useState(false);
  const lock = useLock((s) => s.enabled);
  const [lockable, setLockable] = useState(false);
  useEffect(() => void canLock().then(setLockable), []);
  if (!user) return null;

  async function change(language: Lang) {
    setLang(language);
    await setUser({ ...user!, language });
    // The server uses it for notifications. Without a signal, this phone still changes.
    await api<User>('/api/me/', { method: 'PATCH', body: { language } }).catch(() => undefined);
    void cache.invalidateQueries({ queryKey: ['notices'] });
  }
  const leave = () => {
    setBusy(true);
    void signOut().finally(() => setBusy(false));
  };

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View>
        <Text size="title" weight={700}>{user.name}</Text>
        <Text tint={color.soft}>{`${tr(`settings.role.${user.role}`)}, ${user.company_name}`}</Text>
        <Text tint={color.soft}>{user.phone}</Text>
      </View>
      <Section title={tr('settings.language')}>
        <Choice<Lang> value={lang} onChange={(l) => void change(l)} options={[{ value: 'en', label: 'English' }, { value: 'ne', label: 'नेपाली' }]} />
      </Section>
      {lockable && <Toggle label={tr('lock.setting')} value={lock} onChange={(v) => void setLock(v, tr('lock.reason'))} />}
      {user.role === 'dispatcher' && <CompanyPhone />}
      <ChangePassword />
      <Button
        kind="danger" label={tr('settings.signOut')} busy={busy}
        onPress={() => (duty ? confirm(tr('settings.signOutDuty'), 'settings.signOut', leave) : leave())}
      />
    </ScrollView>
  );
}

function CompanyPhone() {
  const tr = useT();
  const user = useSession((s) => s.user)!;
  const save = useSave();
  const [phone, setPhone] = useState(user.company_phone ?? '');
  const [done, setDone] = useState(false);
  const go = () =>
    save.run(async () => {
      const c = await api<{ phone: string }>('/api/company/', { method: 'PATCH', body: { phone: phone.replace(/[\s-]/g, '') } });
      await setUser({ ...user, company_phone: c.phone });
      setDone(true);
    });
  return (
    <Section title={tr('account.company')}>
      <Field
        label={tr('account.companyPhone')} hint={tr('account.companyHint')} value={phone} keyboardType="phone-pad" error={save.field('phone')}
        onChangeText={(v) => {
          setPhone(v);
          setDone(false);
        }}
      />
      {done && <Notice text={tr('account.saved')} />}
      <Button kind="plain" label={tr('common.save')} busy={save.busy} onPress={go} />
    </Section>
  );
}

function ChangePassword() {
  const tr = useT();
  const save = useSave();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const [old, setOld] = useState('');
  const [next, setNext] = useState('');
  const go = () =>
    save.run(async () => {
      await startSession(
        await api<{ access: string; refresh: string; user: User }>('/api/auth/change-password/', { method: 'POST', body: { old, new: next } }),
      );
      setOld('');
      setNext('');
      setOpen(false);
      setDone(true);
    });
  if (!open)
    return (
      <View style={{ gap: 10 }}>
        {done && <Notice text={tr('account.done')} />}
        <Button kind="plain" icon="lock-reset" label={tr('account.password')} onPress={() => setOpen(true)} />
      </View>
    );
  return (
    <Section title={tr('account.password')}>
      <PasswordField label={tr('account.old')} value={old} onChangeText={setOld} error={save.field('old')} autoComplete="current-password" />
      <PasswordField label={tr('account.new')} value={next} onChangeText={setNext} error={save.field('password')} hint={`${tr('register.hint')} ${tr('account.hint')}`} autoComplete="new-password" />
      {!!save.error && !save.field('old') && !save.field('password') && <Notice tone="bad" text={errorText(save.error)} />}
      <Button label={tr('common.save')} busy={save.busy} disabled={!old || !next} onPress={go} />
    </Section>
  );
}
