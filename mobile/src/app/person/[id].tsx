import { LinearGradient } from 'expo-linear-gradient';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { MyEmail } from '@/components/MyEmail';
import { useAuthOptions } from '@/lib/queries';
import { phoneText } from '@/lib/region';
import { useState } from 'react';
import { Image, Linking, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSave } from '@/components/Form';
import { photoUrl } from '@/components/mapPage';
import { ReactionBar, ReactionNames } from '@/components/Reactions';
import { Avatar, Blank, Button, Field, Icon, IconButton, Notice, Plate, Text, confirm, errorText, useStyles, type IconName } from '@/components/ui';
import { api, setUser, useSession } from '@/lib/api';
import { startCall } from '@/lib/calls';
import { day, useT, when } from '@/lib/i18n';
import { useConnected } from '@/lib/live';
import { pickPortrait } from '@/lib/photo';
import { patchPerson, useLiveDrivers, usePeople } from '@/lib/queries';
import { tileOf, useColors } from '@/lib/theme';
import type { LiveDriver, Person, Reaction, User } from '@/lib/types';

/** One person's page: their photo, what they say about themselves, and ways to reach them. */
export default function PersonScreen() {
  const color = useColors();
  const styles = useStyles();
  const tr = useT();
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  const me = useSession((s) => s.user)!;
  const q = usePeople();
  const p = q.data?.find((x) => x.id === id);
  const [large, setLarge] = useState(false);
  if (!p)
    return (
      <>
        <Stack.Screen options={{ title: '' }} />
        <Blank loading={q.isPending} error={q.error} onRetry={q.refetch} text={tr('person.gone')} />
      </>
    );
  const mine = p.id === me.id;
  // A driver reaches dispatchers through the office's shared conversation.
  const chat = mine ? null : p.role === me.role ? `direct-${p.id}` : me.role === 'dispatcher' ? `office-${p.id}` : `office-${me.id}`;
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 32, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
      <Stack.Screen options={{ title: mine ? tr('person.mine') : '' }} />
      <LinearGradient colors={[tileOf(p.name, color), color.lane]} start={{ x: 0, y: 0 }} end={{ x: 1.2, y: 1.2 }} style={{ height: 140, marginHorizontal: 16, borderRadius: 32 }} />
      <View style={{ alignItems: 'center', marginTop: -72, paddingHorizontal: 20, gap: 4 }}>
        <Pressable disabled={!p.photo} onPress={() => setLarge(true)} accessibilityRole="button" accessibilityLabel={tr('person.photoOf', { name: p.name })} style={{ borderRadius: 74, borderWidth: 5, borderColor: color.page }}>
          <Avatar id={p.id} name={p.name} size={136} on={p.online && !mine} />
        </Pressable>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text size="title" weight={800} style={{ textAlign: 'center' }}>{p.name}</Text>
          {p.verified && <Icon name="check-decagram" tint={color.blue} />}
        </View>
        <Text tint={p.online ? color.green : color.soft} weight={600}>
          {`${tr(`settings.role.${p.role}`)}, ${p.online || mine ? tr('chat.online') : p.last_seen ? tr('chat.lastSeen', { time: when(p.last_seen) }) : me.company_name}`}
        </Text>
        {!!p.photo && (
          <View style={{ alignItems: 'center', gap: 8, marginTop: 8 }}>
            {!mine && <ReactionBar list={p.reactions ?? []} onReact={(sign) => void reactTo(p, me.id, sign)} />}
            <ReactionNames list={p.reactions ?? []} />
          </View>
        )}
        {!!p.about && !mine && <Text size="big" style={{ textAlign: 'center', marginTop: 6 }}>{p.about}</Text>}
      </View>
      <View style={{ padding: 16, gap: 16 }}>
        {chat && p.active && (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button kind="lane" icon="message-text-outline" label={tr('person.write')} style={{ flex: 1 }} onPress={() => router.push({ pathname: '/chat/[id]', params: { id: chat } })} />
            <IconButton filled icon="phone" label={tr('call.voice')} onPress={() => void startCall(chat, false)} />
            <IconButton filled icon="video" label={tr('call.video')} onPress={() => void startCall(chat, true)} />
          </View>
        )}
        {mine && <Mine p={p} />}
        <View style={styles.card}>
          {!!p.phone && <Line icon="phone-outline" text={phoneText(p.phone)} onPress={mine ? undefined : () => void Linking.openURL(`tel:${p.phone}`)} />}
          {!!p.email && !mine && <Line icon="email-outline" text={p.email} onPress={() => void Linking.openURL(`mailto:${p.email}`)} />}
          <Line icon="office-building-outline" text={me.company_name} />
          <Line icon="calendar-blank-outline" text={tr('person.since', { day: day(p.since) })} />
          {me.role === 'dispatcher' && p.role === 'driver' && <OnDuty id={p.id} />}
        </View>
      </View>
      {large && <Large p={p} onClose={() => setLarge(false)} />}
    </ScrollView>
  );
}

/** Shown at once, and put right by the server's answer. */
async function reactTo(p: Person, me: number, sign: string) {
  const before = p.reactions ?? [];
  patchPerson(p.id, { reactions: [...before.filter((r) => r.user !== me), ...(sign ? [{ user: me, sign }] : [])] });
  try {
    patchPerson(p.id, { reactions: await api<Reaction[]>(`/api/people/${p.id}/react/`, { method: 'PUT', body: { sign } }) });
  } catch {
    patchPerson(p.id, { reactions: before });
  }
}

function Line({ icon, text, onPress }: { icon: IconName; text: string; onPress?: () => void }) {
  const styles = useStyles();
  const color = useColors();
  return (
    <Pressable disabled={!onPress} onPress={onPress} accessibilityRole={onPress ? 'link' : undefined} style={styles.row}>
      <Icon name={icon} tint={color.soft} />
      <Text style={{ flex: 1, textDecorationLine: onPress ? 'underline' : 'none' }}>{text}</Text>
    </Pressable>
  );
}

function OnDuty({ id }: { id: number }) {
  const styles = useStyles();
  const tr = useT();
  const color = useColors();
  const d: LiveDriver | undefined = useLiveDrivers(useConnected()).data?.find((x) => x.driver === id);
  if (!d) return null;
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push('/map')} style={styles.row}>
      <Icon name="map-marker-radius-outline" tint={color.soft} />
      <Text style={{ flex: 1 }}>{tr('person.onDuty')}</Text>
      <Plate plate={d.plate} kind={d.kind} />
      <Icon name="chevron-right" tint={color.soft} />
    </Pressable>
  );
}

function Mine({ p }: { p: Person }) {
  const tr = useT();
  const save = useSave();
  const words = useSave();
  const byMail = useAuthOptions().data?.email;
  const [denied, setDenied] = useState(false);
  const [about, setAbout] = useState(p.about);
  const [email, setEmail] = useState(p.email);
  const [done, setDone] = useState(false);
  const keep = async (u: User) => {
    await setUser(u);
    patchPerson(p.id, { photo: u.photo ?? '', about: u.about ?? '', email: u.email ?? '' });
  };
  const choose = (camera: boolean) =>
    save.run(async () => {
      const photo = await pickPortrait(camera);
      setDenied(photo === 'denied');
      if (photo && photo !== 'denied') await keep(await api<User>('/api/me/photo/', { method: 'PUT', body: { photo } }));
    });
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {Platform.OS !== 'web' && <Button icon="camera-outline" label={tr('person.take')} busy={save.busy} style={{ flexGrow: 1 }} onPress={() => void choose(true)} />}
        <Button kind={Platform.OS === 'web' ? 'main' : 'plain'} icon="image-outline" label={tr(p.photo ? 'person.change' : 'person.add')} busy={save.busy} style={{ flexGrow: 1 }} onPress={() => void choose(false)} />
        {!!p.photo && <Button kind="danger" icon="delete-outline" label={tr('person.remove')} disabled={save.busy} style={{ flexGrow: 1 }} onPress={() => confirm(tr('person.removeAsk'), 'person.remove', () => void save.run(async () => keep(await api<User>('/api/me/photo/', { method: 'DELETE' }))))} />}
      </View>
      <Text size="small">{tr('person.who')}</Text>
      {denied && <Notice tone="bad" text={tr('delivery.photoDenied')} />}
      {!!save.error && <Notice tone="bad" text={errorText(save.error)} />}
      <Field
        label={tr('person.about')} placeholder={tr('person.aboutHint')} value={about} maxLength={160} error={words.field('about')}
        onChangeText={(v) => {
          setAbout(v);
          setDone(false);
        }}
      />
      {byMail ? <MyEmail onDone={keep} /> : <Field
        label={tr('team.email')} hint={tr('person.emailHint')} value={email} error={words.field('email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false}
        onChangeText={(v) => {
          setEmail(v);
          setDone(false);
        }}
      />}
      {done && <Notice text={tr('account.saved')} />}
      {(about.trim() !== p.about || (!byMail && email.trim().toLowerCase() !== p.email)) && (
        <Button
          label={tr('common.save')} busy={words.busy}
          onPress={() => void words.run(async () => {
            await keep(await api<User>('/api/me/', { method: 'PATCH', body: { about: about.trim(), ...(!byMail && { email: email.trim() }) } }));
            setDone(true);
          })}
        />
      )}
    </View>
  );
}

function Large({ p, onClose }: { p: Person; onClose: () => void }) {
  const tr = useT();
  const { top } = useSafeAreaInsets();
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={tr('common.close')} style={{ flex: 1, backgroundColor: '#000000EE', justifyContent: 'center' }}>
        <Image source={{ uri: photoUrl(p.photo) }} resizeMode="contain" accessibilityLabel={tr('person.photoOf', { name: p.name })} style={{ width: '100%', height: '80%' }} />
        <View style={{ position: 'absolute', top: top + 10, right: 14 }}><Icon name="close" size={30} tint="#FFFFFF" /></View>
      </Pressable>
    </Modal>
  );
}
