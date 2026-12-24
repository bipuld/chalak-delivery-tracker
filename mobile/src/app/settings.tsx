import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, Linking, Platform, Pressable, ScrollView, View } from 'react-native';

import { useSave } from '@/components/Form';
import { Picker } from '@/components/Picker';
import { IdentityTag } from '@/components/identity';
import { Avatar, Button, Choice, Field, Icon, Notice, PasswordField, Section, Text, Toggle, confirm, errorText, useStyles } from '@/components/ui';
import { api, setUser, startSession, useSession } from '@/lib/api';
import { LANGUAGES, setLang, useLang, useT } from '@/lib/i18n';
import { canLock, setLock, useLock } from '@/lib/lock';
import { cache, signOut, useIdentity } from '@/lib/queries';
import { COUNTRIES, myZone, phoneText, regionOf, useRegion } from '@/lib/region';
import { rich } from '@/lib/rich';
import { setStay, useStay } from '@/lib/stay';
import { useDuty } from '@/lib/tracking';
import type { Lang, User } from '@/lib/types';
import { setMode, useColors, useMode, type Mode } from '@/lib/theme';
import { BUILD, canUpdate, checkUpdate, getUpdate, useUpdate } from '@/lib/update';
import { askBrowser, canAskBrowser } from '@/lib/toasts';

export default function Settings() {
  const color = useColors();
  const styles = useStyles();
  const tr = useT();
  const user = useSession((s) => s.user);
  const lang = useLang((s) => s.lang);
  const duty = useDuty((s) => s.duty);
  const [busy, setBusy] = useState(false);
  const mode = useMode((s) => s.mode);
  const [ask, setAsk] = useState(canAskBrowser);
  const lock = useLock((s) => s.enabled);
  const stay = useStay((s) => s.on);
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
      <Pressable accessibilityRole="button" accessibilityLabel={tr('person.mine')} onPress={() => router.push({ pathname: '/person/[id]', params: { id: String(user.id) } })} style={[styles.card, { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 18 }]}>
        <Avatar id={user.id} name={user.name} size={68} />
      <View style={{ flex: 1 }}>
        <Text size="big" weight={700}>{user.name}</Text>
        <Text tint={color.soft}>{`${tr(`settings.role.${user.role}`)}, ${user.company_name}`}</Text>
        <Text tint={color.soft}>{phoneText(user.phone)}</Text>
      </View>
        <Icon name="chevron-right" tint={color.soft} />
      </Pressable>
      {user.role === 'driver' && <MyIdentity />}
      <Section title={tr('theme.title')}>
        <Choice<Mode> value={mode} onChange={setMode} options={[{ value: 'auto', label: tr('theme.auto') }, { value: 'light', label: tr('theme.light') }, { value: 'dark', label: tr('theme.dark') }]} />
      </Section>
      {ask && <Button kind="plain" icon="bell-ring-outline" label={tr('settings.browser')} onPress={() => void askBrowser().then(() => setAsk(false))} />}
      <Section title={tr('settings.language')}>
        <Choice<Lang> value={lang} onChange={(l) => void change(l)} options={LANGUAGES} />
      </Section>
      {lockable && <Toggle label={tr('lock.setting')} value={lock} onChange={(v) => void setLock(v, tr('lock.reason'))} />}
      {rich.possible && <Toggle label={tr('stay.setting')} value={stay} onChange={(v) => void setStay(v)} />}
      {user.role === 'dispatcher' && <RequireIdentity />}
      {user.role === 'dispatcher' && <CompanyPhone />}
      {user.role === 'dispatcher' && <Button kind="plain" icon="connection" label={tr('connect.title')} onPress={() => router.push('/connect')} />}
      <Authenticator />
      <ChangePassword />
      {canUpdate && <Version />}
      <Text size="small" tint={color.soft} onPress={() => void Linking.openURL('https://www.met.no/en')} accessibilityRole="link">{tr('settings.weather')}</Text>
      <Button
        kind="danger" label={tr('settings.signOut')} busy={busy}
        onPress={() => (duty ? confirm(tr('settings.signOutDuty'), 'settings.signOut', leave) : leave())}
      />
    </ScrollView>
  );
}

/** Which version this is, and whether there is a newer one. */
function Version() {
  const tr = useT();
  const save = useSave();
  const found = useUpdate((s) => s.found);
  const [checked, setChecked] = useState(false);
  return (
    <Section title={tr('update.version', { n: String(BUILD) })}>
      {checked && !found && <Notice text={tr('update.none')} />}
      {!!save.error && <Notice tone="bad" text={errorText(save.error)} />}
      {found ? <Button kind="lane" icon="download" label={tr('update.go')} onPress={getUpdate} /> : <Button kind="plain" icon="update" label={tr('update.check')} busy={save.busy} onPress={() => void save.run(async () => { await checkUpdate(true); setChecked(true); })} />}
    </Section>
  );
}

function MyIdentity() {
  const tr = useT();
  const state = useIdentity().data?.state;
  return (
    <Section title={tr('id.title')}>
      {state && <IdentityTag state={state} />}
      <Button kind="plain" icon="shield-account-outline" label={tr('id.title')} onPress={() => router.push('/identity')} />
    </Section>
  );
}

function RequireIdentity() {
  const tr = useT();
  const color = useColors();
  const save = useSave();
  const company = useQuery({ queryKey: ['company'], queryFn: () => api<{ require_verification: boolean; delivery_code: boolean }>('/api/company/') });
  if (!company.data) return null;
  return (
    <Section title={tr('settings.trust')}>
      <Toggle
        label={tr('id.require')} value={company.data.require_verification}
        onChange={(v) => void save.run(async () => void cache.setQueryData(['company'], await api('/api/company/', { method: 'PATCH', body: { require_verification: v } }).then(async (c) => { await setUser({ ...useSession.getState().user!, must_verify: v }); return c; })))}
      />
      <Toggle label={tr('code.setting')} value={company.data.delivery_code} onChange={(v) => void save.run(async () => void cache.setQueryData(['company'], await api('/api/company/', { method: 'PATCH', body: { delivery_code: v } })))} />
      <Text size="small" tint={color.soft}>{tr('code.settingHint')}</Text>
      {!!save.error && <Notice tone="bad" text={errorText(save.error)} />}
    </Section>
  );
}

function CompanyPhone() {
  const tr = useT();
  const user = useSession((s) => s.user)!;
  const save = useSave();
  const [phone, setPhone] = useState(user.company_phone ?? '');
  const [done, setDone] = useState(false);
  const here = useRegion();
  const company = useQuery({ queryKey: ['company'], queryFn: () => api<{ time_zone: string }>('/api/company/') }).data;
  const move = (country: string) =>
    save.run(async () => {
      const c = await api<{ country: string; time_zone: string }>('/api/company/', { method: 'PATCH', body: { country, time_zone: regionOf(country).zones.includes(myZone()) ? myZone() : regionOf(country).zones[0] } });
      cache.setQueryData(['company'], c);
      await setUser({ ...user, country: c.country });
      void cache.invalidateQueries();
    });
  const go = () =>
    save.run(async () => {
      const c = await api<{ phone: string }>('/api/company/', { method: 'PATCH', body: { phone: phone.trim() } });
      cache.setQueryData(['company'], c);
      await setUser({ ...user, company_phone: c.phone });
      setDone(true);
    });
  return (
    <Section title={tr('account.company')}>
      <Picker label={tr('country.title')} hint={tr('country.hint')} value={here.code} onChange={(c) => void move(c)} options={COUNTRIES} />
      {company && here.zones.length > 1 && (
        <Picker
          label={tr('country.zone')} value={company.time_zone || here.zones[0]} options={here.zones.map((z) => ({ value: z, label: z.replace(/_/g, ' ') }))}
          onChange={(time_zone) => void save.run(async () => void cache.setQueryData(['company'], await api('/api/company/', { method: 'PATCH', body: { time_zone } })))}
        />
      )}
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

/** Links an authenticator app, so a forgotten password can be reset without anyone's help. */
function Authenticator() {
  const tr = useT();
  const save = useSave();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [link, setLink] = useState<{ secret: string; link: string; qr: string } | null>(null);
  const [code, setCode] = useState('');
  const q = useQuery({ queryKey: ['authenticator'], queryFn: () => api<{ on: boolean }>('/api/auth/authenticator/') });
  if (!q.data) return null;
  const on = q.data.on;
  const done = (x: { on: boolean }) => {
    cache.setQueryData(['authenticator'], x);
    setOpen(false);
    setLink(null);
    setPassword('');
    setCode('');
  };
  const start = () => save.run(async () => setLink(await api('/api/auth/authenticator/', { method: 'POST', body: { password } })));
  const confirmCode = () => save.run(async () => done(await api('/api/auth/authenticator/', { method: 'PUT', body: { code: code.replace(/\s/g, '') } })));
  const off = () => save.run(async () => done(await api('/api/auth/authenticator/', { method: 'DELETE', body: { password } })));
  return (
    <Section title={tr('totp.title')}>
      <Text>{tr(on ? 'totp.on' : 'totp.why')}</Text>
      {link ? (
        <>
          <Text>{tr('totp.scan')}</Text>
          <Image source={{ uri: link.qr }} accessibilityLabel={tr('totp.scan')} resizeMode="contain" style={{ width: 220, height: 220, borderRadius: 12, backgroundColor: '#FFFFFF' }} />
          {Platform.OS !== 'web' && <Button kind="plain" icon="open-in-new" label={tr('totp.open')} onPress={() => void Linking.openURL(link.link).catch(() => undefined)} />}
          <Text size="small">{tr('totp.key')}</Text>
          <Text weight={600} selectable>{link.secret.replace(/(.{4})(?=.)/g, '$1 ')}</Text>
          <Field label={tr('totp.code')} value={code} onChangeText={setCode} error={save.field('code')} keyboardType="number-pad" maxLength={7} />
          <Button label={tr('totp.confirm')} busy={save.busy} disabled={code.replace(/\s/g, '').length !== 6} onPress={confirmCode} />
        </>
      ) : open ? (
        <>
          <PasswordField label={tr('account.old')} value={password} onChangeText={setPassword} error={save.field('password')} autoComplete="current-password" />
          <Button kind={on ? 'danger' : 'main'} label={tr(on ? 'totp.off' : 'totp.next')} busy={save.busy} disabled={!password} onPress={on ? off : start} />
        </>
      ) : (
        <Button kind="plain" icon="cellphone-key" label={tr(on ? 'totp.off' : 'totp.start')} onPress={() => setOpen(true)} />
      )}
      {!!save.error && !save.field('password') && !save.field('code') && <Notice tone="bad" text={errorText(save.error)} />}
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
