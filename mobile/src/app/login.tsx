import { Link } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Field, Notice, PasswordField, Text, errorText, useStyles } from '@/components/ui';
import { Vehicle } from '@/components/Vehicle';
import { ApiError, account, api, startSession, useSession } from '@/lib/api';
import { API_URL, canChooseServer, chooseServer } from '@/lib/config';
import { LANGUAGES, setLang, useLang, useT } from '@/lib/i18n';
import { useAuthOptions } from '@/lib/queries';
import type { User } from '@/lib/types';
import { useColors } from '@/lib/theme';
import { useRegion } from '@/lib/region';
import { useWide } from '@/lib/wide';

export default function Login() {
  const color = useColors();
  const styles = useStyles();
  const tr = useT();
  const lang = useLang((s) => s.lang);
  const wide = useWide();
  const here = useRegion();
  const byMail = useAuthOptions().data?.email;
  const moved = useSession((s) => s.moved);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  async function go() {
    setBusy(true);
    setError(undefined);
    try {
      await startSession(
        await api<{ access: string; refresh: string; user: User }>('/api/auth/login/', {
          method: 'POST', auth: false, body: { phone: account(phone), password },
        }),
      );
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: color.sign }}><SafeAreaView style={{ flex: 1 }}>
      <StatusBar style="light" />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, flexDirection: wide ? 'row' : 'column' }}>
          <View style={{ padding: wide ? 48 : 24, paddingTop: 12, flexGrow: 1, flexBasis: wide ? '50%' : undefined, overflow: 'hidden' }}>
            <View aria-hidden style={{ position: 'absolute', backgroundColor: color.lane, borderRadius: 400, ...(wide ? { width: 620, height: 620, right: -170, bottom: -130 } : { width: 330, height: 330, right: -110, bottom: -96 }) }} />
            <View style={{ flexDirection: 'row', alignSelf: 'flex-end', gap: 18 }}>
              {LANGUAGES.filter((l) => l.value !== lang && (l.value !== 'ne' || here.code === 'NP')).map((l) => (
                <Pressable key={l.value} accessibilityRole="button" onPress={() => setLang(l.value)} style={{ minHeight: 44, justifyContent: 'center' }}><Text tint={color.onSign} weight={600}>{l.label}</Text></Pressable>
              ))}
            </View>
            <View style={{ gap: 4, maxWidth: wide ? 520 : 330 }}>
              <Text weight={800} tint={color.onSign} style={{ fontSize: wide ? 96 : 54, lineHeight: wide ? 120 : 70, letterSpacing: -2.5 }}>{lang === 'ne' ? 'चालक' : 'Chalak'}</Text>
              <Text size="big" weight={600} tint={color.signSoft}>{tr('app.tagline')}</Text>
            </View>
            <View style={{ flexGrow: 1 }} />
            <Vehicle kind="van" driving width={wide ? 560 : 250} style={{ alignSelf: 'flex-end', marginRight: wide ? -20 : -18, marginTop: wide ? 0 : -34, marginBottom: wide ? 10 : -4 }} />
          </View>
          <View style={{ backgroundColor: color.page, borderTopLeftRadius: 36, borderTopRightRadius: wide ? 0 : 36, borderBottomLeftRadius: wide ? 36 : 0, flexBasis: wide ? '50%' : undefined, justifyContent: 'center' }}>
            <View style={[styles.page, { gap: 16, maxWidth: 480 }]}>
              {moved && !error && <Notice tone="bad" text={tr('login.moved')} />}
              <Field
                label={tr(byMail ? 'login.accountMail' : 'login.account')} hint={byMail ? tr('login.accountHint') : undefined} value={phone} onChangeText={setPhone} keyboardType="email-address" autoCorrect={false}
                autoComplete="username" textContentType="username" autoCapitalize="none"
              />
              <PasswordField
                label={tr('login.password')} value={password} onChangeText={setPassword}
                autoComplete="current-password" textContentType="password" onSubmitEditing={() => phone && password && go()}
              />
              {!!error && (
                <Notice tone="bad" text={loginError(error, tr)} />
              )}
              <Button kind="lane" label={tr('login.go')} onPress={go} busy={busy} disabled={!phone || !password} />
              {canChooseServer && <Server />}
              <Link href="/forgot" asChild>
                <Pressable accessibilityRole="link" style={{ minHeight: 44, justifyContent: 'center', alignItems: 'center' }}>
                  <Text weight={600} style={{ textDecorationLine: 'underline' }}>{tr('login.forgot')}</Text>
                </Pressable>
              </Link>
              <Link href="/register" asChild>
                <Pressable accessibilityRole="link" style={{ minHeight: 44, justifyContent: 'center', alignItems: 'center' }}>
                  <Text weight={600} style={{ textDecorationLine: 'underline' }}>{tr('login.new')}</Text>
                </Pressable>
              </Link>
              <Text size="small" tint={color.soft} style={{ textAlign: 'center' }}>{tr(byMail ? 'login.driverMail' : 'login.driverHint')}</Text>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView></View>
  );
}

function loginError(e: unknown, tr: ReturnType<typeof useT>) {
  if (e instanceof ApiError && e.status === 401) return tr('login.wrong');
  if (e instanceof ApiError && e.field('detail')?.startsWith('Too many wrong')) return tr('login.locked');
  if (e instanceof ApiError && e.status === 400 && e.field('phone')) return tr('login.officeEmail');
  return errorText(e);
}

/** Only in a test build: which computer or server to use. */
function Server() {
  const tr = useT();
  const [url, setUrl] = useState(API_URL.includes('localhost') ? '' : API_URL);
  const [state, setState] = useState<'' | 'busy' | 'ok' | 'bad'>('');
  const save = async () => {
    setState('busy');
    setState((await chooseServer(url)) ? 'ok' : 'bad');
  };
  return (
    <View style={{ gap: 10 }}>
      <Field label={tr('server.label')} hint={tr('server.hint')} value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
      {state === 'ok' && <Notice text={tr('server.ok')} />}
      {state === 'bad' && <Notice tone="bad" text={tr('server.bad')} />}
      <Button kind="plain" label={tr('server.use')} busy={state === 'busy'} disabled={!url.trim()} onPress={() => void save()} />
    </View>
  );
}
