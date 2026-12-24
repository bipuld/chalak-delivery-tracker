import { router, useIsFocused } from 'expo-router';
import { memo, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Animated, AppState, FlatList, KeyboardAvoidingView, Platform, Pressable, TextInput, View } from 'react-native';

import { api, useSession } from '@/lib/api';
import { startCall, useCall, useGroupCall } from '@/lib/calls';
import { drop, markRead, open, react, say, typing, useMessages, useTyping, type Typist } from '@/lib/chat';
import { clock, day, useLang, useT, when } from '@/lib/i18n';
import { useAI } from '@/lib/queries';
import { MOST, pickMedia, takeFiles, type Picked, type Source } from '@/lib/photo';
import { reads } from '@/lib/region';
import { play } from '@/lib/sounds';
import { useColors } from '@/lib/theme';
import { toast } from '@/lib/toasts';
import type { ChatInfo, ChatMessage } from '@/lib/types';
import { Media } from './Media';
import { Tray } from './Tray';
import { ReactionBar, ReactionChips, ReactionNames } from './Reactions';
import { Avatar, Blank, Button, Icon, IconButton, Notice, Text, confirm, useFont, errorText } from './ui';

/** Phones have their own keyboard for these. */
const EMOJI = ['😀', '😂', '😊', '😍', '😎', '🤔', '😢', '😡', '👍', '👎', '👏', '🙏', '💪', '👌', '🤝', '👋', '❤️', '🔥', '🎉', '✅', '❌', '⚠️', '📦', '🛵', '🚗', '🚚', '⛽', '📍', '🏠', '💰', '⏰', '☕'];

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

/** True while the person can really see the page: a browser tab may be hidden, a phone app in the background. */
function useSeen() {
  const focused = useIsFocused();
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    if (Platform.OS !== 'web') {
      const sub = AppState.addEventListener('change', (s) => setVisible(s === 'active'));
      return () => sub.remove();
    }
    const look = () => setVisible(!document.hidden);
    look();
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);
  return focused && visible;
}

/** One conversation. `bare` leaves the name to the screen's own header. */
export function Chat({ chat, offset = 0, bare = false, about, onAbout }: { chat: ChatInfo; offset?: number; bare?: boolean; about?: boolean; onAbout?: () => void }) {
  const tr = useT();
  const color = useColors();
  const font = useFont();
  const me = useSession((s) => s.user)!;
  const seen = useSeen();
  const key = chat.key;
  const q = useMessages(key);
  const typist = useTyping((s) => s[key]);
  const group = useGroupCall((s) => s.call);
  const inside = useCall((s) => s.inside);
  const [text, setText] = useState('');
  const [choosing, setChoosing] = useState(false);
  const [smiling, setSmiling] = useState(false);
  const [denied, setDenied] = useState(false);
  const [chosen, setChosen] = useState<Picked[]>([]);
  const [waiting, setWaiting] = useState(false);
  const [over, setOver] = useState(false);
  const frame = useRef<ComponentRef<typeof View>>(null);
  const rows = q.data?.pages.flatMap((p) => p.messages) ?? [];
  const newest = rows.find((m) => m.sender !== me.id && m.id)?.id ?? 0;
  const got = Math.max(chat.got, q.data?.pages[0]?.got ?? 0);
  const read = Math.max(chat.read, q.data?.pages[0]?.read ?? 0);
  const name = chat.kind === 'team' ? tr('chat.team') : chat.name;
  const status = typist
    ? chat.kind === 'direct' ? tr('chat.typing') : tr('chat.typingName', { name: typist.name.split(' ')[0] })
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
    if (waiting || (!words && !chosen.length)) return;
    setText('');
    setSmiling(false);
    setChoosing(false);
    setChosen([]);
    play('sent');
    if (!chosen.length) return void say(key, words);
    // The words stand under the first one.
    chosen.forEach((file, i) => void say(key, i ? '' : words, undefined, file));
  };

  const ready = !waiting && (!!text.trim() || chosen.length > 0);

  // They wait in a row above the text field until the person sends them.
  const room = MOST - chosen.length;
  const gather = async (work: (ready: (p: Picked) => void) => Promise<'denied' | void>) => {
    setWaiting(true);
    const said = await work((p) => setChosen((all) => [...all, p].slice(0, MOST))).catch(() => toast(tr('chat.cannotOpen'), tr('chat.cannotOpenHint')));
    setWaiting(false);
    setDenied(said === 'denied');
  };
  const attach = (source: Source) => {
    setChoosing(false);
    if (room > 0) void gather((ready) => pickMedia(source, room, ready));
  };
  const drops = useRef<(files: File[]) => void>(undefined);
  useEffect(() => {
    drops.current = (files) => { if (files.length && room > 0 && !waiting) void gather((ready) => takeFiles(files, room, ready)); };
  });
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const at = frame.current as unknown as HTMLElement;
    const has = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const move = (e: DragEvent) => { if (has(e)) { e.preventDefault(); setOver(true); } };
    const leave = (e: DragEvent) => { if (!at.contains(e.relatedTarget as Node | null)) setOver(false); };
    const drop = (e: DragEvent) => { if (!has(e)) return; e.preventDefault(); setOver(false); drops.current?.([...e.dataTransfer!.files]); };
    const paste = (e: ClipboardEvent) => { const files = [...(e.clipboardData?.files ?? [])]; if (files.length) { e.preventDefault(); drops.current?.(files); } };
    at.addEventListener('dragover', move);
    at.addEventListener('dragleave', leave);
    at.addEventListener('drop', drop);
    at.addEventListener('paste', paste);
    return () => {
      at.removeEventListener('dragover', move);
      at.removeEventListener('dragleave', leave);
      at.removeEventListener('drop', drop);
      at.removeEventListener('paste', paste);
    };
  }, []);

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={offset} style={{ flex: 1, backgroundColor: color.page }}>
      <View ref={frame} style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: color.card, borderBottomWidth: 1, borderColor: color.line }}>
        <Pressable disabled={!chat.person} accessibilityRole="button" accessibilityLabel={tr('person.open', { name })} onPress={() => router.push({ pathname: '/person/[id]', params: { id: String(chat.person) } })}><Avatar id={chat.person} name={name} on={chat.online} /></Pressable>
        <View style={{ flex: 1 }}>
          {!bare && <Text size="big" weight={700} numberOfLines={1}>{name}</Text>}
          <Text size={bare ? undefined : 'small'} weight={typist || chat.online ? 600 : 400} tint={typist || chat.online ? color.green : color.soft} numberOfLines={1} accessibilityLiveRegion="polite">{status}</Text>
        </View>
        <IconButton filled icon="phone" label={tr('call.voice')} onPress={() => void startCall(key, false)} />
        <IconButton filled icon="video" label={tr('call.video')} onPress={() => void startCall(key, true)} />
        {onAbout && <IconButton filled={about} icon="dock-right" label={tr('chat.about')} onPress={onAbout} />}
      </View>
      {chat.kind === 'team' && group && !inside && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 8, backgroundColor: color.greenPale }}>
          <Icon name={group.video ? 'video' : 'phone'} tint={color.green} />
          <Text weight={700} tint={color.green} style={{ flex: 1 }}>{tr('call.running', { n: group.members.length })}</Text>
          <Button kind="lane" label={tr('call.join')} onPress={() => void startCall('team', group.video)} />
        </View>
      )}
      {rows.length ? (
        <FlatList
          initialNumToRender={14} maxToRenderPerBatch={10} windowSize={9}
          inverted data={rows} keyExtractor={(m) => m.client_id} contentContainerStyle={{ padding: 16, gap: 4 }}
          keyboardShouldPersistTaps="handled" onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage()}
          ListHeaderComponent={typist ? <Typing who={typist} names={chat.kind !== 'direct'} /> : undefined}
          renderItem={({ item, index }) => <Bubble m={item} newer={rows[index - 1]} older={rows[index + 1]} mine={item.sender === me.id} got={got} read={read} ticks={chat.kind !== 'team' || !!item.local} names={chat.kind !== 'direct'} onRetry={() => (item.problem ? confirm(tr('chat.dropAsk'), 'chat.drop', () => drop(item)) : void say(key, item.text, item))} />}
        />
      ) : (
        <View style={{ flex: 1, justifyContent: 'center' }}><Blank loading={q.isPending} error={q.error} onRetry={q.refetch} text={tr('chat.empty')} /></View>
      )}
      {denied && <View style={{ padding: 12 }}><Notice tone="bad" text={tr('delivery.photoDenied')} /></View>}
      {(chosen.length > 0 || waiting) && <Tray list={chosen} waiting={waiting} full={room <= 0} onDrop={(i) => setChosen((all) => all.filter((_, k) => k !== i))} />}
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
      {smiling && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 2, padding: 10, paddingBottom: 0, backgroundColor: color.card }}>
          {EMOJI.map((e) => <Pressable key={e} accessibilityRole="button" accessibilityLabel={e} onPress={() => setText((x) => x + e)} style={(p) => ({ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: p.pressed || (p as { hovered?: boolean }).hovered ? color.press : undefined })}><Text style={{ fontSize: 25, lineHeight: 34 }}>{e}</Text></Pressable>)}
        </View>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, padding: 12, backgroundColor: color.card, borderTopWidth: smiling || choosing ? 0 : 1, borderColor: color.line }}>
        <IconButton icon={choosing ? 'close' : 'paperclip'} label={tr('chat.attach')} onPress={() => { setSmiling(false); setChoosing(!choosing); }} />
        {Platform.OS === 'web' && <IconButton icon={smiling ? 'keyboard-outline' : 'emoticon-happy-outline'} label={tr('chat.emoji')} onPress={() => { setChoosing(false); setSmiling(!smiling); }} />}
        <TextInput
          value={text} placeholder={tr(chosen.length ? 'chat.caption' : 'chat.write')} accessibilityLabel={tr('chat.write')} placeholderTextColor={color.soft}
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
          onPress={send} disabled={!ready} accessibilityRole="button" accessibilityLabel={tr('chat.send')}
          style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: color.lane, alignItems: 'center', justifyContent: 'center', opacity: ready ? 1 : 0.4 }}
        >
          <Icon name="send" tint={color.onLane} />
        </Pressable>
      </View>
      {over && (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, margin: 12, borderRadius: 24, borderWidth: 3, borderStyle: 'dashed', borderColor: color.lane, backgroundColor: color.lanePale, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
          <Icon name="tray-arrow-down" size={48} />
          <Text size="big" weight={800}>{tr('chat.dropHere')}</Text>
        </View>
      )}
      </View>
    </KeyboardAvoidingView>
  );
}

/** Three moving dots, where the next message will be. */
function Typing({ who, names }: { who: Typist; names: boolean }) {
  const tr = useT();
  const color = useColors();
  const [beat] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(beat, { toValue: 1, duration: 1100, useNativeDriver: Platform.OS !== 'web' }));
    loop.start();
    return () => loop.stop();
  }, [beat]);
  return (
    <View accessible accessibilityLiveRegion="polite" accessibilityLabel={tr('chat.typingName', { name: who.name.split(' ')[0] })} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 8 }}>
      <Avatar id={who.id} name={who.name} size={30} />
      <View style={{ gap: 3 }}>
        {names && <Text size="small" tint={color.soft}>{tr('chat.typingName', { name: who.name.split(' ')[0] })}</Text>}
        <View style={{ flexDirection: 'row', gap: 5, backgroundColor: color.card, borderRadius: 20, borderBottomLeftRadius: 6, paddingHorizontal: 16, height: 40, alignItems: 'center', alignSelf: 'flex-start' }}>
          {[0, 1, 2].map((i) => {
            const at = [0, 0.15 + i * 0.15, 0.3 + i * 0.15, 0.5 + i * 0.15, 1];
            return (
              <Animated.View
                key={i}
                style={{
                  width: 9, height: 9, borderRadius: 5, backgroundColor: color.soft,
                  opacity: beat.interpolate({ inputRange: at, outputRange: [0.4, 0.4, 1, 0.4, 0.4] }),
                  transform: [{ translateY: beat.interpolate({ inputRange: at, outputRange: [0, 0, -5, 0, 0] }) }],
                }}
              />
            );
          })}
        </View>
      </View>
    </View>
  );
}

interface BubbleProps { m: ChatMessage; newer?: ChatMessage; older?: ChatMessage; mine: boolean; got: number; read: number; ticks: boolean; names: boolean; onRetry: () => void }
const Bubble = memo(function Bubble({ m, newer, older, mine, got, read, ticks, names, onRetry }: BubbleProps) {
  const tr = useT();
  const color = useColors();
  const newDay = !older || new Date(older.created_at).toDateString() !== new Date(m.created_at).toDateString();
  const first = newDay || older.sender !== m.sender;
  const [picking, setPicking] = useState(false);
  const given = m.reactions ?? [];
  const hold = m.id && m.local !== 'failed' ? () => setPicking(true) : undefined;
  // Always beside a photo or video. For words, holding the message does it, and on a computer the button.
  const smile = !!hold && (!!m.media || Platform.OS === 'web') && (
    <Pressable accessibilityRole="button" accessibilityLabel={tr('react.add')} hitSlop={8} onPress={() => setPicking(!picking)} style={({ pressed }) => ({ alignSelf: 'center', width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: color.press, opacity: pressed ? 0.6 : 1 })}>
      <Icon name="emoticon-happy-outline" size={19} tint={color.soft} />
    </Pressable>
  );
  const lang = useLang((s) => s.lang);
  // The app speaks two languages; a phone set to Spanish still gets Spanish here.
  const other = lang === 'en' ? reads().slice(0, 2) || lang : lang;
  const can = useAI().data?.translate && !mine && !!m.id && m.text.trim().length > 1;
  const [words, setWords] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const translate = async () => {
    if (words) return setWords(null);
    setWorking(true);
    try {
      setWords((await api<{ text: string }>(`/api/messages/${m.id}/translate/`, { method: 'POST', body: { to: other } })).text);
    } catch (e) {
      toast(tr('chat.translate'), errorText(e));
    } finally {
      setWorking(false);
    }
  };
  const last = newer?.sender !== m.sender || new Date(newer.created_at).toDateString() !== new Date(m.created_at).toDateString();
  return (
    <View style={{ gap: 4 }}>
      {newDay && <Text size="small" tint={color.soft} style={{ textAlign: 'center', marginVertical: 10 }}>{day(m.created_at)}</Text>}
      {picking && (
        <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', gap: 5, marginLeft: mine ? 0 : 38 }}>
          <ReactionBar list={given} onReact={(sign) => {
            setPicking(false);
            void react(m, sign);
          }} />
          <ReactionNames list={given} />
        </View>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, justifyContent: mine ? 'flex-end' : 'flex-start' }}>
      {mine && smile}
      {!mine && (last ? <Avatar id={m.sender} name={m.sender_name || '?'} size={30} /> : <View style={{ width: 30 }} />)}
      <Pressable
        disabled={m.local !== 'failed' && !hold} onPress={m.local === 'failed' ? onRetry : undefined} onLongPress={hold} delayLongPress={280} accessibilityRole={m.media ? undefined : m.local === 'failed' ? 'button' : 'text'}
        style={{
          maxWidth: '76%', marginTop: first ? 8 : 0, paddingHorizontal: m.media ? 6 : 15, paddingVertical: m.media ? 6 : 9, gap: m.media ? 4 : 0,
          borderRadius: 20, borderBottomRightRadius: mine ? 6 : 20, borderBottomLeftRadius: mine ? 20 : 6,
          backgroundColor: mine ? color.bubble : color.card, 
        }}
      >
        {first && !mine && names && <Text size="small" weight={700} tint={color.main} style={{ paddingHorizontal: m.media ? 8 : 0 }}>{m.sender_name}</Text>}
        {!!m.media && <Media m={m} tint={mine ? color.onBubble : color.text} onHold={hold} />}
        {!!m.text && <Text tint={mine ? color.onBubble : color.text} selectable={Platform.OS === 'web'} style={{ paddingHorizontal: m.media ? 8 : 0, maxWidth: m.media ? 250 : undefined }}>{m.text}</Text>}
        {!!words && <Text weight={600} style={{ paddingHorizontal: m.media ? 8 : 0, paddingTop: 6, marginTop: 6, borderTopWidth: 1, borderColor: color.line }}>{words}</Text>}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-end', paddingHorizontal: m.media ? 8 : 0 }}>
          {can && <Pressable accessibilityRole="button" disabled={working} hitSlop={12} onPress={() => void translate()}><Text weight={700} tint={color.soft} style={{ fontSize: 12, lineHeight: 16, marginRight: 8, opacity: working ? 0.5 : 1 }}>{tr(words ? 'chat.translated' : 'chat.translate')}</Text></Pressable>}
          <Text tint={mine ? color.onBubble : color.soft} style={{ fontSize: 12, lineHeight: 16, opacity: 0.85 }}>{clock(m.created_at)}</Text>
          {mine && ticks && <Ticks m={m} got={got} read={read} tint={color.onBubble} bright={color.dark ? '#9DCBFF' : '#1F57D6'} />}
        </View>
      </Pressable>
      {!mine && smile}
      </View>
      {given.length > 0 && <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', marginTop: -12, marginLeft: mine ? 0 : 50, marginRight: mine ? 12 : 0 }}><ReactionChips list={given} onPress={() => setPicking(!picking)} /></View>}
      {m.local === 'failed' && <Text size="small" weight={600} tint={color.red} style={{ alignSelf: 'flex-end' }}>{tr(m.problem === 'too_large' ? 'chat.tooLarge' : m.problem === 'not_supported' ? 'chat.notSupported' : m.problem === 'gone' ? 'chat.lost' : 'chat.failed')}</Text>}
    </View>
  );
}, (a, b) => a.m === b.m && a.older === b.older && a.newer === b.newer && a.got === b.got && a.read === b.read && a.ticks === b.ticks);
