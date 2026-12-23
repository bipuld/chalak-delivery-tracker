import { useIsFocused } from 'expo-router';
import { memo, useEffect, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, TextInput, View } from 'react-native';

import { useSession } from '@/lib/api';
import { startCall } from '@/lib/calls';
import { drop, markRead, open, say, typing, useMessages, useTyping } from '@/lib/chat';
import { clock, day, useT, when } from '@/lib/i18n';
import { pickMedia, type Source } from '@/lib/photo';
import { useColors } from '@/lib/theme';
import { toast } from '@/lib/toasts';
import type { ChatInfo, ChatMessage } from '@/lib/types';
import { Media } from './Media';
import { Avatar, Blank, Button, Icon, IconButton, Notice, Text, confirm, useFont } from './ui';

const stage = (m: ChatMessage, got: number, read: number) => (m.local === 'sending' ? 'sending' : m.id <= read ? 'read' : m.id <= got ? 'got' : 'sent');

/** One tick: the server has it. Two: it has arrived. Two coloured: it was read. */
export function Ticks({ m, got, read, tint, bright }: { m: ChatMessage; got: number; read: number; tint: string; bright?: string }) {
  const tr = useT();
  const color = useColors();
  if (m.local === 'failed') return null;
  const state = stage(m, got, read);
  return (
    <View accessible accessibilityLabel={tr(`tick.${state}`)}>
      <Icon name={state === 'sending' ? 'clock-outline' : state === 'sent' ? 'check' : 'check-all'} size={16} tint={state === 'read' ? (bright ?? color.blue) : tint} />
    </View>
  );
}

/** True while the person can really see the page: a browser tab may be hidden. */
function useSeen() {
  const focused = useIsFocused();
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const look = () => setVisible(!document.hidden);
    look();
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);
  return focused && visible;
}

/** One conversation. `bare` leaves the name to the screen's own header. */
export function Chat({ chat, offset = 0, bare = false }: { chat: ChatInfo; offset?: number; bare?: boolean }) {
  const tr = useT();
  const color = useColors();
  const font = useFont();
  const me = useSession((s) => s.user)!;
  const seen = useSeen();
  const key = chat.key;
  const q = useMessages(key);
  const typist = useTyping((s) => s[key]);
  const [text, setText] = useState('');
  const [choosing, setChoosing] = useState(false);
  const [denied, setDenied] = useState(false);
  const rows = q.data?.pages.flatMap((p) => p.messages) ?? [];
  const newest = rows.find((m) => m.sender !== me.id && m.id)?.id ?? 0;
  const got = Math.max(chat.got, q.data?.pages[0]?.got ?? 0);
  const read = Math.max(chat.read, q.data?.pages[0]?.read ?? 0);
  const name = chat.kind === 'team' ? tr('chat.team') : chat.name;
  const status = typist
    ? chat.kind === 'direct' ? tr('chat.typing') : tr('chat.typingName', { name: typist.split(' ')[0] })
    : chat.kind === 'team' ? tr('chat.people', { n: chat.people })
      : chat.online ? tr('chat.online')
        : chat.last_seen ? tr('chat.lastSeen', { time: when(chat.last_seen) }) : tr(chat.role === 'driver' ? 'chat.driver' : chat.role ? 'chat.dispatcher' : 'chat.office');

  useEffect(() => {
    if (!seen) return;
    open.chat = key;
    return () => {
      if (open.chat === key) open.chat = null;
    };
  }, [key, seen]);
  useEffect(() => {
    if (seen && newest) markRead(key, newest);
  }, [key, seen, newest]);

  const send = () => {
    const words = text.trim();
    if (!words) return;
    setText('');
    void say(key, words);
  };

  // What is written becomes the words under the photo or video.
  const attach = async (source: Source) => {
    setChoosing(false);
    const file = await pickMedia(source).catch(() => {
      toast(tr('chat.cannotOpen'), tr('chat.cannotOpenHint'));
      return null;
    });
    setDenied(file === 'denied');
    if (!file || file === 'denied') return;
    setText('');
    void say(key, text.trim(), undefined, file);
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={offset} style={{ flex: 1, backgroundColor: color.page }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: color.card, borderBottomWidth: 1, borderColor: color.line }}>
        <Avatar name={name} on={chat.online} />
        <View style={{ flex: 1 }}>
          {!bare && <Text size="big" weight={700} numberOfLines={1}>{name}</Text>}
          <Text size={bare ? undefined : 'small'} weight={typist || chat.online ? 600 : 400} tint={typist || chat.online ? color.green : color.soft} numberOfLines={1} accessibilityLiveRegion="polite">{status}</Text>
        </View>
        {chat.kind !== 'team' && (
          <>
            <IconButton filled icon="phone" label={tr('call.voice')} onPress={() => void startCall(key, false)} />
            <IconButton filled icon="video" label={tr('call.video')} onPress={() => void startCall(key, true)} />
          </>
        )}
      </View>
      {rows.length ? (
        <FlatList
          initialNumToRender={14} maxToRenderPerBatch={10} windowSize={9}
          inverted data={rows} keyExtractor={(m) => m.client_id} contentContainerStyle={{ padding: 16, gap: 4 }}
          keyboardShouldPersistTaps="handled" onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage()}
          renderItem={({ item, index }) => <Bubble m={item} older={rows[index + 1]} mine={item.sender === me.id} got={got} read={read} ticks={chat.kind !== 'team' || !!item.local} names={chat.kind !== 'direct'} onRetry={() => (item.problem ? confirm(tr('chat.dropAsk'), 'chat.drop', () => drop(item)) : void say(key, item.text, item))} />}
        />
      ) : (
        <View style={{ flex: 1, justifyContent: 'center' }}><Blank loading={q.isPending} error={q.error} onRetry={q.refetch} text={tr('chat.empty')} /></View>
      )}
      {denied && <View style={{ padding: 12 }}><Notice tone="bad" text={tr('delivery.photoDenied')} /></View>}
      {choosing && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 12, paddingBottom: 0, backgroundColor: color.card }}>
          {Platform.OS !== 'web' && (
            <>
              <Button kind="plain" icon="camera-outline" label={tr('chat.takePhoto')} style={{ flexGrow: 1 }} onPress={() => void attach('camera')} />
              <Button kind="plain" icon="video-outline" label={tr('chat.film')} style={{ flexGrow: 1 }} onPress={() => void attach('film')} />
            </>
          )}
          <Button kind="plain" icon="image-multiple-outline" label={tr('chat.library')} style={{ flexGrow: 1 }} onPress={() => void attach('library')} />
          <Button kind="plain" icon="file-document-outline" label={tr('chat.file')} style={{ flexGrow: 1 }} onPress={() => void attach('file')} />
        </View>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 12, backgroundColor: color.card, borderTopWidth: 1, borderColor: color.line }}>
        <IconButton icon={choosing ? 'close' : 'paperclip'} label={tr('chat.attach')} onPress={() => setChoosing(!choosing)} />
        <TextInput
          value={text} placeholder={tr('chat.write')} accessibilityLabel={tr('chat.write')} placeholderTextColor={color.soft}
          multiline rows={Platform.OS === 'web' ? 1 : undefined} maxLength={2000} submitBehavior="submit" onSubmitEditing={send} keyboardAppearance={color.dark ? 'dark' : 'light'}
          onChangeText={(v) => {
            setText(v);
            if (v) typing(key);
          }}
          onKeyPress={(e) => {
            // On a computer Enter sends, and Shift+Enter makes a new line.
            const key = e.nativeEvent as unknown as KeyboardEvent;
            if (Platform.OS === 'web' && key.key === 'Enter' && !key.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          style={{ flex: 1, minHeight: 46, maxHeight: 130, borderRadius: 23, backgroundColor: color.press, color: color.text, fontFamily: font(400), fontSize: 16, paddingHorizontal: 18, paddingVertical: 12, outlineWidth: 0 }}
        />
        <Pressable
          onPress={send} disabled={!text.trim()} accessibilityRole="button" accessibilityLabel={tr('chat.send')}
          style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: color.lane, alignItems: 'center', justifyContent: 'center', opacity: text.trim() ? 1 : 0.4 }}
        >
          <Icon name="send" tint={color.onLane} />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

interface BubbleProps { m: ChatMessage; older?: ChatMessage; mine: boolean; got: number; read: number; ticks: boolean; names: boolean; onRetry: () => void }
const Bubble = memo(function Bubble({ m, older, mine, got, read, ticks, names, onRetry }: BubbleProps) {
  const tr = useT();
  const color = useColors();
  const newDay = !older || new Date(older.created_at).toDateString() !== new Date(m.created_at).toDateString();
  const first = newDay || older.sender !== m.sender;
  return (
    <View style={{ gap: 4 }}>
      {newDay && <Text size="small" tint={color.soft} style={{ textAlign: 'center', marginVertical: 10 }}>{day(m.created_at)}</Text>}
      <Pressable
        disabled={m.local !== 'failed'} onPress={onRetry} accessibilityRole={m.local === 'failed' ? 'button' : m.media ? undefined : 'text'}
        style={{
          alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '82%', marginTop: first ? 8 : 0, paddingHorizontal: m.media ? 6 : 15, paddingVertical: m.media ? 6 : 9, gap: m.media ? 4 : 0,
          borderRadius: 20, borderBottomRightRadius: mine ? 6 : 20, borderBottomLeftRadius: mine ? 20 : 6,
          backgroundColor: mine ? color.bubble : color.card, 
        }}
      >
        {first && !mine && names && <Text size="small" weight={700} tint={color.main} style={{ paddingHorizontal: m.media ? 8 : 0 }}>{m.sender_name}</Text>}
        {!!m.media && <Media m={m} tint={mine ? color.onBubble : color.text} />}
        {!!m.text && <Text tint={mine ? color.onBubble : color.text} selectable style={{ paddingHorizontal: m.media ? 8 : 0, maxWidth: m.media ? 250 : undefined }}>{m.text}</Text>}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-end', paddingHorizontal: m.media ? 8 : 0 }}>
          <Text tint={mine ? color.onBubble : color.soft} style={{ fontSize: 12, lineHeight: 16, opacity: 0.85 }}>{clock(m.created_at)}</Text>
          {mine && ticks && <Ticks m={m} got={got} read={read} tint={color.onBubble} bright={color.dark ? '#9DCBFF' : '#1F57D6'} />}
        </View>
      </Pressable>
      {m.local === 'failed' && <Text size="small" weight={600} tint={color.red} style={{ alignSelf: 'flex-end' }}>{tr(m.problem === 'too_large' ? 'chat.tooLarge' : m.problem === 'not_supported' ? 'chat.notSupported' : m.problem === 'gone' ? 'chat.lost' : 'chat.failed')}</Text>}
    </View>
  );
}, (a, b) => a.m === b.m && a.older === b.older && a.got === b.got && a.read === b.read && a.ticks === b.ticks);
