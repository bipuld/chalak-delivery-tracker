import { Link } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Field, Notice, PasswordField, Text, color, errorText, styles } from '@/components/ui';
import { ApiError, api, startSession } from '@/lib/api';
import { setLang, useLang, useT } from '@/lib/i18n';
import type { User } from '@/lib/types';

export default function Login() {
  const tr = useT();
  const lang = useLang((s) => s.lang);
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
          method: 'POST', auth: false, body: { phone: phone.replace(/[\s-]/g, ''), password },
        }),
      );
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.ink }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
          <View style={{ padding: 24, paddingTop: 20, gap: 4, flexGrow: 1 }}>
            <Pressable
              accessibilityRole="button" onPress={() => setLang(lang === 'en' ? 'ne' : 'en')}
              style={{ alignSelf: 'flex-end', minHeight: 44, justifyContent: 'center' }}
            >
              <Text tint={color.white} weight={600}>{lang === 'en' ? 'नेपाली' : 'English'}</Text>
            </Pressable>
            <View style={{ flexGrow: 1, minHeight: 40 }} />
            <Text weight={700} tint={color.gold} style={{ fontSize: 52, lineHeight: 72 }}>{lang === 'ne' ? 'चालक' : 'Chalak'}</Text>
            <Text size="big" tint={color.white}>{tr('app.tagline')}</Text>
          </View>
          <View style={{ backgroundColor: color.paper, borderTopLeftRadius: 20, borderTopRightRadius: 20 }}>
            <View style={[styles.page, { gap: 16, maxWidth: 480 }]}>
              <Field
                label={tr('login.phone')} value={phone} onChangeText={setPhone} keyboardType="phone-pad"
                autoComplete="tel" textContentType="username" autoCapitalize="none"
              />
              <PasswordField
                label={tr('login.password')} value={password} onChangeText={setPassword}
                autoComplete="current-password" textContentType="password" onSubmitEditing={() => phone && password && go()}
              />
              {!!error && (
                <Notice tone="bad" text={loginError(error, tr)} />
              )}
              <Button label={tr('login.go')} onPress={go} busy={busy} disabled={!phone || !password} />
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
    </SafeAreaView>
  );
}

function loginError(e: unknown, tr: ReturnType<typeof useT>) {
  if (e instanceof ApiError && e.status === 401) return tr('login.wrong');
  if (e instanceof ApiError && e.field('detail')?.startsWith('Too many wrong')) return tr('login.locked');
  return errorText(e);
}
