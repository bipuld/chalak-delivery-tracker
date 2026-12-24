import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, RefreshControl, ScrollView, TextInput, View, useWindowDimensions } from 'react-native';

import { api, useSession } from '@/lib/api';
import { fileLink, useChats, useTyping } from '@/lib/chat';
import { clock, day, digits, useT } from '@/lib/i18n';
import { usePeople } from '@/lib/queries';
import { phoneText } from '@/lib/region';
import { useColors } from '@/lib/theme';
import type { ChatInfo, ChatMessage } from '@/lib/types';
import { useWide } from '@/lib/wide';
import { CallHistory } from './CallHistory';
import { Chat, Ticks } from './Chat';
import { Thumb } from './Media';
import { Avatar, Blank, Count, Icon, Text, useFont, type IconName } from './ui';

/** Today the time, before that the day. */
const brief = (iso: string) => (new Date(iso).toDateString() === new Date().toDateString() ? clock(iso) : day(iso));

type Show = 'all' | 'unread' | 'calls';

/** Everyone in the company: the newest conversation first, then those not spoken to yet. On a computer the open
 *  conversation is beside the list, and with room its details too. */
export function Inbox() {
  const tr = useT();
  const color = useColors();
  const wide = useWide();
  const { width } = useWindowDimensions();
  const roomy = width >= 1320;
  const q = useChats();
  const [picked, setPicked] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [about, setAbout] = useState(true);
  const all = q.data?.chats ?? [];
  const unread = all.filter((c) => c.unread).length;
  const words = search.trim().toLowerCase();
  const shown = all.filter((c) => (show !== 'unread' || c.unread || c.key === picked) && (!words || (c.kind === 'team' ? tr('chat.team') : c.name).toLowerCase().includes(words)));
  const open = all.find((c) => c.key === picked) ?? (wide ? all.find((c) => c.last) : undefined);

  const list = (
    <View style={wide ? { width: 372, backgroundColor: color.card, borderRadius: 32, overflow: 'hidden' } : { flex: 1 }}>
      <View style={{ padding: 16, paddingBottom: 10, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', height: 50, borderRadius: 25, backgroundColor: wide ? color.page : color.card, paddingHorizontal: 16, gap: 10 }}>
          <Icon name="magnify" tint={color.soft} />
          <Search value={search} onChange={setSearch} label={tr('chat.search')} />
          {!!search && <Pressable accessibilityRole="button" accessibilityLabel={tr('chat.close')} hitSlop={10} onPress={() => setSearch('')}><Icon name="close" size={20} tint={color.soft} /></Pressable>}
        </View>
        <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', backgroundColor: wide ? color.page : color.mainPale, borderRadius: 22, padding: 4 }}>
          {(['all', 'unread', 'calls'] as Show[]).map((k) => (
            <Pressable key={k} accessibilityRole="radio" accessibilityState={{ checked: show === k }} onPress={() => setShow(k)} style={{ flex: 1, height: 38, borderRadius: 19, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: show === k ? color.main : undefined }}>
              <Text size="small" weight={700} tint={show === k ? color.onMain : color.soft}>{tr(`chat.${k}`)}</Text>
              {k === 'unread' && <Count n={unread} />}
            </Pressable>
          ))}
        </View>
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: wide ? 8 : 16, paddingBottom: 16, gap: 2 }} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        {show === 'calls' ? <CallHistory bare /> : shown.length ? (
          shown.map((c) => (
            <Row
              key={c.key} c={c} on={wide && open?.key === c.key}
              onPress={() => (wide ? setPicked(c.key) : router.push({ pathname: '/chat/[id]', params: { id: c.key } }))}
            />
          ))
        ) : (
          <Blank loading={q.isPending} error={q.error} onRetry={q.refetch} text={tr(words ? 'chat.noMatch' : show === 'unread' ? 'chat.noUnread' : 'chat.nobody')} />
        )}
      </ScrollView>
    </View>
  );
  if (!wide) return list;
  return (
    <View style={{ flex: 1, flexDirection: 'row', gap: 14, padding: 14, paddingTop: 2 }}>
      {list}
      <View style={{ flex: 1, justifyContent: 'center', borderRadius: 32, overflow: 'hidden', backgroundColor: color.page, borderWidth: 1, borderColor: color.line }}>
        {open ? <Chat key={open.key} chat={open} about={roomy ? about : undefined} onAbout={roomy ? () => setAbout(!about) : undefined} /> : <Blank loading={q.isPending} text={tr('chat.pick')} />}
      </View>
      {roomy && about && open && <About key={`about-${open.key}`} chat={open} />}
    </View>
  );
}

function Search({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const color = useColors();
  const font = useFont();
  return <TextInput value={value} onChangeText={onChange} placeholder={label} accessibilityLabel={label} placeholderTextColor={color.soft} autoCorrect={false} keyboardAppearance={color.dark ? 'dark' : 'light'} style={{ flex: 1, height: 46, color: color.text, fontFamily: font(400), fontSize: 16, outlineWidth: 0 }} />;
}

/** Beside the conversation: who it is with, and everything that was shared in it. */
function About({ chat }: { chat: ChatInfo }) {
  const tr = useT();
  const color = useColors();
  const people = usePeople().data ?? [];
  const who = people.find((p) => p.id === chat.person);
  const newest = chat.last?.id ?? 0;
  const q = useQuery({ queryKey: ['shared', chat.key, chat.last?.media ? newest : 0], meta: { keep: false }, queryFn: () => api<{ pictures: ChatMessage[]; files: ChatMessage[] }>(`/api/chats/${chat.key}/files/`) });
  const team = chat.kind === 'team';
  const name = team ? tr('chat.team') : chat.name;
  const head = (text: string, n?: number) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Text weight={800} accessibilityRole="header" style={{ flex: 1 }}>{text}</Text>
      {!!n && <Text size="small" weight={700} tint={color.soft}>{digits(String(n))}</Text>}
    </View>
  );
  return (
    <ScrollView style={{ width: 306, flexGrow: 0, backgroundColor: color.card, borderRadius: 32 }} contentContainerStyle={{ padding: 20, gap: 22 }}>
      <View style={{ alignItems: 'center', gap: 4, paddingTop: 8 }}>
        <Avatar id={chat.person} name={name} size={104} on={chat.online} />
        <Text size="big" weight={800} style={{ textAlign: 'center', marginTop: 8 }}>{name}</Text>
        <Text size="small" tint={color.soft} style={{ textAlign: 'center' }}>{team ? tr('chat.people', { n: chat.people }) : tr(chat.role === 'driver' ? 'chat.driver' : 'chat.dispatcher')}</Text>
        {!!who?.about && <Text size="small" style={{ textAlign: 'center' }}>{who.about}</Text>}
      </View>
      {!team && chat.person && (
        <View style={{ backgroundColor: color.page, borderRadius: 22, paddingVertical: 4 }}>
          {!!who?.phone && <Line icon="phone-outline" text={phoneText(who.phone)} onPress={() => void Linking.openURL(`tel:${who.phone}`)} />}
          {!!who?.email && <Line icon="email-outline" text={who.email} onPress={() => void Linking.openURL(`mailto:${who.email}`)} />}
          <Line icon="account-outline" text={tr('chat.profile')} onPress={() => router.push({ pathname: '/person/[id]', params: { id: String(chat.person) } })} />
        </View>
      )}
      {team && (
        <View style={{ gap: 10 }}>
          {head(tr('chat.members'), people.length)}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {people.filter((p) => p.active).slice(0, 15).map((p) => (
              <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={tr('person.open', { name: p.name })} onPress={() => router.push({ pathname: '/person/[id]', params: { id: String(p.id) } })}><Avatar id={p.id} name={p.name} size={46} on={p.online} /></Pressable>
            ))}
          </View>
        </View>
      )}
      <View style={{ gap: 10 }}>
        {head(tr('chat.pictures'), q.data?.pictures.length)}
        {q.data?.pictures.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{q.data.pictures.slice(0, 12).map((m) => <Thumb key={m.id} m={m} size={83} />)}</View> : <Text size="small" tint={color.soft}>{q.isPending ? '' : tr('chat.nothing')}</Text>}
      </View>
      <View style={{ gap: 10 }}>
        {head(tr('chat.files'), q.data?.files.length)}
        {q.data?.files.length ? q.data.files.slice(0, 8).map((m) => (
          <Pressable key={m.id} accessibilityRole="button" accessibilityLabel={`${tr('chat.save')} ${m.media_name}`} onPress={() => void fileLink(m).then((url) => Linking.openURL(url)).catch(() => undefined)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: color.lilac }}><Icon name="file-document-outline" tint={color.onTile} /></View>
            <View style={{ flex: 1 }}>
              <Text size="small" weight={700} numberOfLines={1}>{m.media_name}</Text>
              <Text size="small" tint={color.soft}>{day(m.created_at)}</Text>
            </View>
            <Icon name="download" size={20} tint={color.soft} />
          </Pressable>
        )) : <Text size="small" tint={color.soft}>{q.isPending ? '' : tr('chat.nothing')}</Text>}
      </View>
    </ScrollView>
  );
}

function Line({ icon, text, onPress }: { icon: IconName; text: string; onPress: () => void }) {
  const color = useColors();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 46, paddingHorizontal: 16, opacity: pressed ? 0.6 : 1 })}>
      <Icon name={icon} size={20} tint={color.soft} />
      <Text size="small" weight={600} numberOfLines={1} style={{ flex: 1 }}>{text}</Text>
      <Icon name="chevron-right" size={18} tint={color.soft} />
    </Pressable>
  );
}

function Row({ c, on, onPress }: { c: ChatInfo; on: boolean; onPress: () => void }) {
  const tr = useT();
  const color = useColors();
  const me = useSession((s) => s.user?.id);
  const typist = useTyping((s) => s[c.key]);
  const name = c.kind === 'team' ? tr('chat.team') : c.name;
  const mine = c.last?.sender === me;
  const words = c.last
    ? `${c.kind === 'team' && !mine ? `${c.last.sender_name.split(' ')[0]}: ` : ''}${c.last.text || c.last.media_name || tr(`chat.${c.last.media || 'file'}`)}`
    : tr(c.kind === 'team' ? 'chat.teamHint' : c.role === 'driver' ? 'chat.driver' : c.role === 'dispatcher' ? 'chat.dispatcher' : 'chat.office');
  return (
    <Pressable
      accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress}
      style={(p) => ({ flexDirection: 'row', alignItems: 'center', gap: 13, padding: 12, borderRadius: 24, backgroundColor: on ? color.lanePale : p.pressed || (p as { hovered?: boolean }).hovered ? color.press : color.card })}
    >
      <Avatar id={c.person} name={name} size={50} on={c.online} />
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
          <Text weight={700} numberOfLines={1} style={{ flex: 1 }}>{name}</Text>
          {c.last && <Text size="small" weight={c.unread ? 700 : 400} tint={c.unread ? color.lane : color.soft}>{brief(c.last.created_at)}</Text>}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          {mine && c.last && !typist && <Ticks m={c.last} got={c.got} read={c.read} tint={color.soft} />}
          <Text size="small" weight={c.unread || typist ? 700 : 400} tint={typist ? color.green : c.unread ? color.text : color.soft} numberOfLines={1} style={{ flex: 1 }}>
            {typist ? (c.kind === 'direct' || !typist.name ? tr('chat.typing') : tr('chat.typingName', { name: typist.name.split(' ')[0] })) : words}
          </Text>
        </View>
      </View>
      <Count n={c.unread} />
    </Pressable>
  );
}
