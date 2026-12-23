import { Link } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { inkOf, Sky, usePhase } from '@/components/home';
import { Button, Field, Notice, PasswordField, Text, errorText, useStyles } from '@/components/ui';
import { ApiError, account, api, startSession } from '@/lib/api';
import { API_URL, canChooseServer, chooseServer } from '@/lib/config';
import { setLang, useLang, useT } from '@/lib/i18n';
import type { User } from '@/lib/types';
import { useColors } from '@/lib/theme';
import { useWide } from '@/lib/wide';

export default function Login() {
  const color = useColors();
  const styles = useStyles();
  const tr = useT();
  const lang = useLang((s) => s.lang);
  const wide = useWide();
  const phase = usePhase();
  const ink = inkOf(phase);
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
    <Sky phase={phase} right={wide ? '54%' : -24} style={{ flex: 1 }}><SafeAreaView style={{ flex: 1 }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, flexDirection: wide ? 'row' : 'column' }}>
          <View style={{ padding: wide ? 48 : 24, paddingTop: 20, gap: 4, flexGrow: 1, flexBasis: wide ? '50%' : undefined }}>
            <Pressable
              accessibilityRole="button" onPress={() => setLang(lang === 'en' ? 'ne' : 'en')}
              style={{ alignSelf: 'flex-end', minHeight: 44, justifyContent: 'center' }}
            >
              <Text tint={ink} weight={600}>{lang === 'en' ? 'नेपाली' : 'English'}</Text>
            </Pressable>
            <View style={{ flexGrow: 1, minHeight: 40 }} />
            <View style={{ gap: 8, paddingBottom: wide ? 0 : 20 }}>
              <Text weight={800} tint={ink} style={{ fontSize: wide ? 96 : 64, lineHeight: wide ? 120 : 84, letterSpacing: -3 }}>{lang === 'ne' ? 'चालक' : 'Chalak'}</Text>
              <Text size="big" weight={600} tint={ink}>{tr('app.tagline')}</Text>
            </View>
            {wide && <View style={{ flexGrow: 1 }} />}
          </View>
          <View style={{ backgroundColor: color.page, borderTopLeftRadius: 36, borderTopRightRadius: wide ? 0 : 36, borderBottomLeftRadius: wide ? 36 : 0, flexBasis: wide ? '50%' : undefined, justifyContent: 'center' }}>
            <View style={[styles.page, { gap: 16, maxWidth: 480 }]}>
              <Field
                label={tr('login.account')} value={phone} onChangeText={setPhone} keyboardType="email-address" autoCorrect={false}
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
              <Text size="small" tint={color.soft} style={{ textAlign: 'center' }}>{tr('login.driverHint')}</Text>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView></Sky>
  );
}

function loginError(e: unknown, tr: ReturnType<typeof useT>) {
  if (e instanceof ApiError && e.status === 401) return tr('login.wrong');
  if (e instanceof ApiError && e.field('detail')?.startsWith('Too many wrong')) return tr('login.locked');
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
