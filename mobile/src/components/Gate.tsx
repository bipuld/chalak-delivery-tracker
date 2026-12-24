import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, setUser, useSession } from '@/lib/api';
import { startCall } from '@/lib/calls';
import { useT } from '@/lib/i18n';
import { cache, signOut, useAuthOptions, useIdentity } from '@/lib/queries';
import { useColors } from '@/lib/theme';
import { useDuty } from '@/lib/tracking';
import type { User } from '@/lib/types';
import { MyEmail } from './MyEmail';
import { Button, Icon, Notice, Text } from './ui';
import { Vehicle } from './Vehicle';

function useMe() {
  // The office can switch a rule on or off at any time.
  return useQuery({ queryKey: ['me'], refetchInterval: 60000, meta: { keep: false }, queryFn: async () => { const u = await api<User>('/api/me/'); await setUser(u); return u; } });
}

/** An account from before email was asked for proves an address first. The server holds to the same rule. */
export function EmailGate({ children }: { children: ReactNode }) {
  const tr = useT();
  const color = useColors();
  const { top, bottom } = useSafeAreaInsets();
  const user = useSession((s) => s.user);
  const duty = useDuty((s) => s.duty);
  useMe();
  if (!user?.needs_email || duty) return children;
  return (
    <ScrollView keyboardShouldPersistTaps="handled" style={{ backgroundColor: color.page }} contentContainerStyle={{ flexGrow: 1, paddingBottom: bottom + 24 }}>
      <StatusBar style="light" />
      <View style={{ backgroundColor: color.sign, paddingTop: top + 26, paddingHorizontal: 24, paddingBottom: 60, overflow: 'hidden' }}>
        <View aria-hidden style={{ position: 'absolute', right: -80, bottom: -90, width: 240, height: 240, borderRadius: 120, backgroundColor: color.lane }} />
        <Text weight={600} tint={color.signSoft} numberOfLines={1}>{user.company_name}</Text>
        <Text weight={800} tint={color.onSign} accessibilityRole="header" style={{ fontSize: 32, lineHeight: 42, letterSpacing: -0.8 }}>{tr('gate.email')}</Text>
      </View>
      <View style={{ width: '100%', maxWidth: 560, alignSelf: 'center', marginTop: -28, borderTopLeftRadius: 32, borderTopRightRadius: 32, backgroundColor: color.page, padding: 18, paddingTop: 24, gap: 18 }}>
        <Text tint={color.soft}>{tr('gate.emailWhy')}</Text>
        <MyEmail first onDone={async (u) => { await setUser(u); void cache.invalidateQueries(); }} />
        <Button kind="danger" label={tr('settings.signOut')} onPress={() => void signOut()} />
      </View>
    </ScrollView>
  );
}

/** Until the office has confirmed who a driver is, this takes the place of the app. The server holds to the same rule. */
export function Gate({ children }: { children: ReactNode }) {
  const user = useSession((s) => s.user);
  const duty = useDuty((s) => s.duty);
  const identity = useIdentity().data;
  const me = useMe();
  const must = me.data?.must_verify ?? user?.must_verify;
  if (!must || duty || (identity?.state ?? user?.identity) === 'verified') return children;
  return <Welcome state={identity?.state ?? user?.identity ?? 'none'} note={identity?.note ?? ''} again={() => void me.refetch()} />;
}

function Welcome({ state, note, again }: { state: string; note: string; again: () => void }) {
  const tr = useT();
  const color = useColors();
  const { top, bottom } = useSafeAreaInsets();
  const user = useSession((s) => s.user)!;
  const byMail = useAuthOptions().data?.email;
  const identity = useIdentity();
  const step = (done: boolean, now: boolean, title: string, text: string) => (
    <View key={title} style={{ flexDirection: 'row', gap: 14, alignItems: 'center', padding: 16 }}>
      <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? color.greenPale : now ? color.lane : color.press }}>
        <Icon name={done ? 'check' : now ? 'arrow-right' : 'lock-outline'} size={21} tint={done ? color.green : now ? color.onLane : color.soft} />
      </View>
      <View style={{ flex: 1 }}>
        <Text weight={700}>{title}</Text>
        <Text size="small" tint={color.soft}>{text}</Text>
      </View>
    </View>
  );
  const sent = state === 'pending';
  return (
    <ScrollView style={{ backgroundColor: color.page }} contentContainerStyle={{ flexGrow: 1, paddingBottom: bottom + 24 }} refreshControl={<RefreshControl refreshing={identity.isRefetching} onRefresh={() => { void identity.refetch(); again(); }} />}>
      <StatusBar style="light" />
      <View style={{ backgroundColor: color.sign, paddingTop: top + 26, paddingHorizontal: 24, paddingBottom: 44, overflow: 'hidden' }}>
        <View aria-hidden style={{ position: 'absolute', right: -80, bottom: -90, width: 280, height: 280, borderRadius: 140, backgroundColor: color.lane }} />
        <Text weight={600} tint={color.signSoft} numberOfLines={1}>{user.company_name}</Text>
        <Text weight={800} tint={color.onSign} accessibilityRole="header" style={{ fontSize: 32, lineHeight: 42, letterSpacing: -0.8 }}>{tr('gate.hello', { name: user.name.split(' ')[0] })}</Text>
        <Vehicle kind="van" driving={sent} width={196} style={{ alignSelf: 'flex-end', marginRight: -10, marginTop: -6 }} />
      </View>
      <View style={{ width: '100%', maxWidth: 560, alignSelf: 'center', marginTop: -28, borderTopLeftRadius: 32, borderTopRightRadius: 32, backgroundColor: color.page, padding: 18, paddingTop: 24, gap: 14 }}>
        <Text tint={color.soft} style={{ paddingHorizontal: 4 }}>{tr(sent ? 'gate.wait' : 'gate.why')}</Text>
        {state === 'rejected' && <Notice tone="bad" text={note || tr('id.rejected')} />}
        <View style={{ backgroundColor: color.card, borderRadius: 28 }}>
          {step(true, false, tr('gate.s1'), byMail && user.email ? user.email : tr('gate.s1text'))}
          {step(sent, !sent, tr('gate.s2'), tr('gate.s2text'))}
          {step(false, sent, tr('gate.s3'), tr('gate.s3text'))}
        </View>
        {!sent && <Button kind="lane" icon="shield-account-outline" label={tr('gate.go')} onPress={() => router.push('/identity')} />}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button kind="plain" icon="message-text-outline" label={tr('today.message')} style={{ flex: 1 }} onPress={() => router.push({ pathname: '/chat/[id]', params: { id: `office-${user.id}` } })} />
          <Button kind="plain" icon="phone" label={tr('call.voice')} style={{ flex: 1 }} onPress={() => void startCall(`office-${user.id}`, false)} />
        </View>
        <Button kind="danger" label={tr('settings.signOut')} onPress={() => void signOut()} />
      </View>
    </ScrollView>
  );
}
