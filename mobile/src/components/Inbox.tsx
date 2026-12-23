import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { useSession } from '@/lib/api';
import { useChats, useTyping } from '@/lib/chat';
import { useT, when } from '@/lib/i18n';
import { useColors } from '@/lib/theme';
import type { ChatInfo } from '@/lib/types';
import { useWide } from '@/lib/wide';
import { CallHistory } from './CallHistory';
import { Chat, Ticks } from './Chat';
import { Avatar, Blank, Count, Field, Text, useStyles } from './ui';

/** Everyone in the company: the newest conversation first, then those not spoken to yet. */
export function Inbox() {
  const tr = useT();
  const color = useColors();
  const styles = useStyles();
  const wide = useWide();
  const q = useChats();
  const [picked, setPicked] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const all = q.data?.chats ?? [];
  const words = search.trim().toLowerCase();
  const shown = words ? all.filter((c) => (c.kind === 'team' ? tr('chat.team') : c.name).toLowerCase().includes(words)) : all;
  const open = all.find((c) => c.key === picked);

  const list = (
    <ScrollView
      style={wide ? { width: 380, flexGrow: 0, backgroundColor: color.page, borderRightWidth: 1, borderColor: color.line } : undefined}
      contentContainerStyle={{ padding: 16, gap: 20 }} keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
    >
      {all.length > 6 && <Field label={tr('chat.search')} value={search} onChangeText={setSearch} autoCorrect={false} />}
      <View style={styles.card}>
        {shown.length ? (
          shown.map((c) => (
            <Row
              key={c.key} c={c} on={wide && picked === c.key}
              onPress={() => (wide ? setPicked(c.key) : router.push({ pathname: '/chat/[id]', params: { id: c.key } }))}
            />
          ))
        ) : (
          <Blank loading={q.isPending} error={q.error} onRetry={q.refetch} text={tr(words ? 'chat.noMatch' : 'chat.nobody')} />
        )}
      </View>
      <CallHistory />
    </ScrollView>
  );
  if (!wide) return list;
  return (
    <View style={{ flex: 1, flexDirection: 'row' }}>
      {list}
      <View style={{ flex: 1, justifyContent: 'center' }}>
        {open ? <Chat key={open.key} chat={open} /> : <Blank loading={false} text={tr('chat.pick')} />}
      </View>
    </View>
  );
}

function Row({ c, on, onPress }: { c: ChatInfo; on: boolean; onPress: () => void }) {
  const tr = useT();
  const color = useColors();
  const styles = useStyles();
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
      style={({ pressed }) => [styles.row, { paddingVertical: 13, backgroundColor: on ? color.mainPale : pressed ? color.press : color.card }]}
    >
      <Avatar id={c.person} name={name} on={c.online} />
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
          <Text weight={700} numberOfLines={1} style={{ flex: 1 }}>{name}</Text>
          {c.last && <Text size="small" tint={c.unread ? color.green : color.soft}>{when(c.last.created_at)}</Text>}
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
