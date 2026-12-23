import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, TextInput, View } from 'react-native';

import { useSession } from '@/lib/api';
import { startCall } from '@/lib/calls';
import { drop, markRead, open, say, useMessages } from '@/lib/chat';
import { clock, day, useT } from '@/lib/i18n';
import { pickMedia, type Source } from '@/lib/photo';
import { useColors } from '@/lib/theme';
import type { ChatMessage } from '@/lib/types';
import { Media } from './Media';
import { Avatar, Blank, Button, Icon, IconButton, Notice, Text, confirm, useFont } from './ui';

/** One conversation between a driver and the office. */
export function Chat({ driver, name, offset = 0 }: { driver: number; name: string; offset?: number }) {
  const tr = useT();
  const color = useColors();
  const font = useFont();
  const me = useSession((s) => s.user)!;
  const focused = useIsFocused();
  const q = useMessages(driver);
  const [text, setText] = useState('');
  const [choosing, setChoosing] = useState(false);
  const [denied, setDenied] = useState(false);
  const rows = q.data?.pages.flatMap((p) => p.messages) ?? [];
  const newest = rows.find((m) => m.sender !== me.id)?.id ?? 0;

  useEffect(() => {
    if (!focused) return;
    open.driver = driver;
    return () => {
      open.driver = null;
    };
  }, [driver, focused]);
  useEffect(() => {
    if (focused && newest) void markRead(driver);
  }, [driver, focused, newest]);

  const send = () => {
    const words = text.trim();
    if (!words) return;
    setText('');
    void say(driver, words);
  };

  // What is written becomes the words under the photo or video.
  const attach = async (source: Source) => {
    setChoosing(false);
    const file = await pickMedia(source).catch(() => null);
    setDenied(file === 'denied');
    if (!file || file === 'denied') return;
    setText('');
    void say(driver, text.trim(), undefined, file);
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={offset} style={{ flex: 1, backgroundColor: color.page }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: color.card, borderBottomWidth: 1, borderColor: color.line }}>
        <Avatar name={name} />
        <Text size="big" weight={700} numberOfLines={1} style={{ flex: 1 }}>{name}</Text>
        <IconButton filled icon="phone" label={tr('call.voice')} onPress={() => void startCall(driver, false)} />
        <IconButton filled icon="video" label={tr('call.video')} onPress={() => void startCall(driver, true)} />
      </View>
      {rows.length ? (
        <FlatList
          inverted data={rows} keyExtractor={(m) => m.client_id} contentContainerStyle={{ padding: 16, gap: 4 }}
          keyboardShouldPersistTaps="handled" onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage()}
          renderItem={({ item, index }) => <Bubble m={item} older={rows[index + 1]} mine={item.sender === me.id} onRetry={() => (item.problem ? confirm(tr('chat.dropAsk'), 'chat.drop', () => drop(item)) : void say(driver, item.text, item))} />}
        />
      ) : (
        <View style={{ flex: 1, justifyContent: 'center' }}><Blank loading={q.isPending} error={q.error} onRetry={q.refetch} text={tr('chat.empty')} /></View>
      )}
      {denied && <View style={{ padding: 12 }}><Notice tone="bad" text={tr('delivery.photoDenied')} /></View>}
      {choosing && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 12, paddingBottom: 0, backgroundColor: color.card }}>
          <Button kind="plain" icon="camera-outline" label={tr('chat.takePhoto')} style={{ flexGrow: 1 }} onPress={() => void attach('camera')} />
          <Button kind="plain" icon="video-outline" label={tr('chat.film')} style={{ flexGrow: 1 }} onPress={() => void attach('film')} />
          <Button kind="plain" icon="image-multiple-outline" label={tr('chat.library')} style={{ flexGrow: 1 }} onPress={() => void attach('library')} />
        </View>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 12, backgroundColor: color.card, borderTopWidth: 1, borderColor: color.line }}>
        <IconButton icon={choosing ? 'close' : 'paperclip'} label={tr('chat.attach')} onPress={() => (Platform.OS === 'web' ? void attach('library') : setChoosing(!choosing))} />
        <TextInput
          value={text} onChangeText={setText} placeholder={tr('chat.write')} accessibilityLabel={tr('chat.write')} placeholderTextColor={color.soft}
          multiline rows={Platform.OS === 'web' ? 1 : undefined} maxLength={2000} submitBehavior="submit" onSubmitEditing={send} keyboardAppearance={color.dark ? 'dark' : 'light'}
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
          style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: color.main, alignItems: 'center', justifyContent: 'center', opacity: text.trim() ? 1 : 0.4 }}
        >
          <Icon name="send" tint={color.onMain} />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

function Bubble({ m, older, mine, onRetry }: { m: ChatMessage; older?: ChatMessage; mine: boolean; onRetry: () => void }) {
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
          backgroundColor: mine ? color.main : color.card, opacity: m.local === 'sending' && !m.media ? 0.6 : 1,
        }}
      >
        {first && !mine && <Text size="small" weight={700} tint={color.main} style={{ paddingHorizontal: m.media ? 8 : 0 }}>{m.sender_name}</Text>}
        {!!m.media && <Media m={m} />}
        {!!m.text && <Text tint={mine ? color.onMain : color.text} selectable style={{ paddingHorizontal: m.media ? 8 : 0, maxWidth: m.media ? 250 : undefined }}>{m.text}</Text>}
        <Text tint={mine ? color.onMain : color.soft} style={{ fontSize: 12, lineHeight: 16, alignSelf: 'flex-end', opacity: 0.85, paddingHorizontal: m.media ? 8 : 0 }}>
          {m.local === 'sending' ? tr('chat.sending') : clock(m.created_at)}
        </Text>
      </Pressable>
      {m.local === 'failed' && <Text size="small" weight={600} tint={color.red} style={{ alignSelf: 'flex-end' }}>{tr(m.problem === 'too_large' ? 'chat.tooLarge' : m.problem === 'not_supported' ? 'chat.notSupported' : m.problem === 'gone' ? 'chat.lost' : 'chat.failed')}</Text>}
    </View>
  );
}
