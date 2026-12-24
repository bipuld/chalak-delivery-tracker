import { router } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { ScrollView, TextInput, View, Pressable } from 'react-native';
import { create } from 'zustand';

import { ApiError, api } from '@/lib/api';
import { say } from '@/lib/chat';
import { useT, type Key } from '@/lib/i18n';
import { useColors } from '@/lib/theme';
import type { MessageDraft, PlanItem } from '@/lib/types';
import { PlanCard } from './Plan';
import { Avatar, Button, Icon, IconButton, Skeleton, Text, useFont } from './ui';

type Card = { kind: 'plan'; items: PlanItem[] } | { kind: 'delivery'; draft: MessageDraft } | { kind: 'message'; driver: number; driver_name: string; text: string };
interface Turn { role: 'user' | 'assistant'; text: string; cards?: Card[] }
/** Kept while the app is open, so the talk goes on after looking at a delivery. */
const useTalk = create<{ turns: Turn[]; busy: boolean; error: Key | null; open: boolean }>(() => ({ turns: [], busy: false, error: null, open: false }));
export const useAskOpen = () => useTalk((s) => s.open);
export const setAskOpen = (open: boolean) => useTalk.setState({ open });
export const forgetTalk = () => useTalk.setState({ turns: [], error: null, open: false });
/** A form that the assistant has filled in, for the next screen. */
export const useDraft = create<{ draft: MessageDraft | null }>(() => ({ draft: null }));

export async function ask(text: string) {
  const { turns, busy } = useTalk.getState();
  if (busy || !text.trim()) return;
  const next: Turn[] = [...turns, { role: 'user', text: text.trim() }];
  useTalk.setState({ turns: next, busy: true, error: null });
  try {
    const r = await api<{ text: string; cards: Card[] }>('/api/ai/ask/', { method: 'POST', body: { turns: next.slice(-15).map((t) => ({ role: t.role, text: t.text || '-' })) } });
    if (useTalk.getState().turns === next) useTalk.setState({ turns: [...next, { role: 'assistant', text: r.text, cards: r.cards }] });
  } catch (e) {
    useTalk.setState({ error: e instanceof ApiError && e.offline ? 'error.offline' : e instanceof ApiError && e.status === 429 ? 'ask.limit' : 'ask.failed', turns: turns });
  } finally {
    useTalk.setState({ busy: false });
  }
}

const QUICK: Key[] = ['ask.q1', 'ask.q2', 'ask.q3', 'ask.q4'];

/** The assistant: a screen on a phone, a panel at the side on a computer. */
export function Ask({ onClose }: { onClose?: () => void }) {
  const tr = useT();
  const color = useColors();
  const font = useFont();
  const { turns, busy, error } = useTalk();
  const [text, setText] = useState('');
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const send = (words: string) => {
    setText('');
    void ask(words);
  };
  return (
    <View style={{ flex: 1, backgroundColor: color.page }}>
      {onClose && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 20, paddingRight: 8, paddingVertical: 12 }}>
          <Spark />
          <View style={{ flex: 1 }}>
            <Text weight={800} size="big">{tr('ask.title')}</Text>
            <Text size="small" tint={color.soft}>{tr('ask.sub')}</Text>
          </View>
          {turns.length > 0 && <IconButton icon="square-edit-outline" label={tr('ask.new')} onPress={() => useTalk.setState({ turns: [], error: null })} />}
          <IconButton icon="close" label={tr('chat.close')} onPress={onClose} />
        </View>
      )}
      <ScrollView ref={list} onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 18, gap: 14, flexGrow: 1 }}>
        {!turns.length && (
          <View style={{ gap: 18, flex: 1, justifyContent: 'flex-end' }}>
            <Text size="big" weight={600}>{tr('ask.hello')}</Text>
            <View style={{ gap: 9 }}>
              {QUICK.map((q) => (
                <Pressable key={q} accessibilityRole="button" onPress={() => send(tr(q))} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: pressed ? color.press : color.card, borderRadius: 22, paddingHorizontal: 16, minHeight: 52, paddingVertical: 8 })}>
                  <Text weight={600} style={{ flex: 1 }}>{tr(q)}</Text>
                  <Icon name="arrow-top-right" size={18} tint={color.soft} />
                </Pressable>
              ))}
            </View>
          </View>
        )}
        {turns.map((t, i) =>
          t.role === 'user' ? (
            <View key={i} style={{ alignSelf: 'flex-end', maxWidth: '86%', backgroundColor: color.main, borderRadius: 22, borderBottomRightRadius: 6, paddingHorizontal: 16, paddingVertical: 10 }}><Text tint={color.onMain}>{t.text}</Text></View>
          ) : (
            <View key={i} style={{ gap: 12, paddingRight: 8 }} accessibilityLiveRegion="polite">
              {!!t.text && <Text selectable style={{ lineHeight: 24 }}>{t.text.replace(/\*\*/g, '')}</Text>}
              {t.cards?.map((c, n) => <Suggestion key={n} c={c} />)}
            </View>
          ),
        )}
        {busy && (
          <View accessible accessibilityLabel={tr('ask.thinking')} style={{ gap: 9 }}>
            <Text size="small" weight={600} tint={color.soft}>{tr('ask.thinking')}</Text>
            <Skeleton style={{ width: '82%' }} /><Skeleton style={{ width: '58%' }} />
          </View>
        )}
        {error && <Text tint={color.red} weight={600}>{tr(error)}</Text>}
      </ScrollView>
      <View style={{ padding: 14, gap: 7 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, backgroundColor: color.card, borderRadius: 28, padding: 6, paddingLeft: 18 }}>
          <TextInput
            value={text} onChangeText={setText} onSubmitEditing={() => send(text)} submitBehavior="submit" returnKeyType="send" maxLength={2000} multiline accessibilityLabel={tr('ask.write')} placeholder={tr('ask.write')} placeholderTextColor={color.soft} keyboardAppearance={color.dark ? 'dark' : 'light'}
            style={{ flex: 1, minHeight: 44, maxHeight: 130, paddingVertical: 11, color: color.text, fontFamily: font(400), fontSize: 16, outlineWidth: 0 }}
          />
          <Pressable accessibilityRole="button" accessibilityLabel={tr('chat.send')} disabled={!text.trim() || busy} onPress={() => send(text)} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: color.lane, alignItems: 'center', justifyContent: 'center', opacity: text.trim() && !busy ? 1 : 0.4 }}>
            <Icon name="arrow-up" tint={color.onLane} />
          </Pressable>
        </View>
        <Text size="small" tint={color.soft} style={{ textAlign: 'center', fontSize: 12 }}>{tr('ask.check')}</Text>
      </View>
    </View>
  );
}

export function Spark({ size = 42, soft = false }: { size?: number; soft?: boolean }) {
  const color = useColors();
  return <View style={{ width: size, height: size, borderRadius: soft ? size / 2 : size / 2.6, backgroundColor: soft ? color.lilac : color.lane, alignItems: 'center', justifyContent: 'center' }}><Icon name="creation" size={size * 0.55} tint={soft ? color.onTile : color.onLane} /></View>;
}

function Suggestion({ c }: { c: Card }) {
  const tr = useT();
  const color = useColors();
  const [sent, setSent] = useState(false);
  if (c.kind === 'plan') return <PlanCard items={c.items} />;
  const frame = { backgroundColor: color.card, borderRadius: 24, borderWidth: 1, borderColor: color.line, padding: 16, gap: 12 };
  if (c.kind === 'delivery')
    return (
      <View style={frame}>
        <View>
          <Text weight={700}>{c.draft.customer_name}</Text>
          <Text size="small" tint={color.soft}>{c.draft.address}</Text>
          {!!c.draft.notes && <Text size="small">{c.draft.notes}</Text>}
        </View>
        <Button kind="lane" icon="pencil-outline" label={tr('ask.form')} onPress={() => { useDraft.setState({ draft: c.draft }); router.push('/delivery/new'); }} />
      </View>
    );
  return (
    <View style={frame}>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Avatar id={c.driver} name={c.driver_name} size={36} />
        <Text style={{ flex: 1 }}>{c.text}</Text>
      </View>
      <Button kind="lane" icon={sent ? 'check' : 'send'} label={sent ? tr('ask.sent') : tr('ask.send', { name: c.driver_name.split(' ')[0] })} disabled={sent} onPress={() => { setSent(true); void say(`office-${c.driver}`, c.text); }} />
    </View>
  );
}
