import { useInfiniteQuery, useQuery, type InfiniteData } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { create } from 'zustand';

import { ApiError, api, currentUser, upload } from './api';
import { API_URL } from './config';
import { signal } from './link';
import type { Picked } from './photo';
import { cache } from './queries';
import type { ChatInfo, ChatMessage, Reaction } from './types';

interface Part { messages: ChatMessage[]; more: boolean; got: number; read: number }
type Pages = InfiniteData<Part, number>;
interface Chats { unread: number; chats: ChatInfo[] }

export const useChats = () => useQuery({ queryKey: ['chats'], refetchInterval: 90000, queryFn: () => api<Chats>('/api/chats/') });
export const useChat = (key: string) => useChats().data?.chats.find((c) => c.key === key);

/** Changes the list at once, without asking the server again. */
function patchChats(change: (chats: ChatInfo[]) => ChatInfo[]) {
  cache.setQueryData<Chats>(['chats'], (old) => {
    if (!old) return old;
    const chats = change(old.chats);
    return { chats, unread: chats.reduce((n, c) => n + c.unread, 0) };
  });
}
export const patchChat = (key: string, change: Partial<ChatInfo>) => patchChats((all) => all.map((c) => (c.key === key ? { ...c, ...change } : c)));

export const useMessages = (key: string) =>
  useInfiniteQuery({
    queryKey: ['chat', key], initialPageParam: 0, refetchInterval: 90000,
    queryFn: async ({ pageParam }) => {
      const part = await api<Part>(`/api/chats/${key}/${pageParam ? `?before=${pageParam}` : ''}`);
      return pageParam ? part : { ...part, messages: [...newer(key, part.messages), ...part.messages] };
    },
    getNextPageParam: (last) => (last.more ? last.messages.at(-1)?.id : undefined),
  });

/** What this device has and the answer lacks: messages not sent yet, or that came in while it was loading. */
function newer(key: string, loaded: ChatMessage[]) {
  const known = new Set(loaded.map((m) => m.client_id));
  const have = cache.getQueryData<Pages>(['chat', key])?.pages.flatMap((p) => p.messages) ?? [];
  return have.filter((m) => !known.has(m.client_id) && (m.local || m.id > (loaded[0]?.id ?? 0)));
}

/** Puts a message at its place, replacing the copy that was still on its way. */
export function place(m: ChatMessage) {
  cache.setQueryData<Pages>(['chat', m.chat], (old) => {
    if (!old) return m.sender === currentUser()?.id ? { pages: [{ messages: [m], more: false, got: 0, read: 0 }], pageParams: [0] } : old;
    if (old.pages.some((p) => p.messages.some((x) => x.client_id === m.client_id)))
      return { ...old, pages: old.pages.map((p) => ({ ...p, messages: p.messages.map((x) => (x.client_id === m.client_id ? m : x)) })) };
    const [first, ...rest] = old.pages;
    return { ...old, pages: [{ ...first, messages: [m, ...first.messages] }, ...rest] };
  });
}

/** A message from the live link, or one of ours that the server has accepted. */
export function arrive(m: ChatMessage) {
  const mine = m.sender === currentUser()?.id;
  if (!cache.getQueryData(['chat', m.chat])) void cache.invalidateQueries({ queryKey: ['chat', m.chat] });
  place(m);
  if (!cache.getQueryData<Chats>(['chats'])?.chats.some((c) => c.key === m.chat)) return void cache.invalidateQueries({ queryKey: ['chats'] });
  patchChats((all) => {
    const chat = all.find((c) => c.key === m.chat)!;
    if (chat.last && chat.last.id >= m.id) return all;
    const unread = mine ? chat.unread : open.chat === m.chat ? 0 : chat.unread + 1;
    return [{ ...chat, last: m, unread }, ...all.filter((c) => c !== chat)];
  });
  if (!mine && m.chat !== 'team') signal({ type: 'got', chat: m.chat, id: m.id });
}

export function onTicks(key: string, got: number, read: number) {
  patchChat(key, { got, read });
  cache.setQueryData<Pages>(['chat', key], (old) => old && { ...old, pages: old.pages.map((p, i) => (i ? p : { ...p, got, read })) });
}

export const onReactions = (chat: string, id: number, reactions: Reaction[]) =>
  cache.setQueryData<Pages>(['chat', chat], (old) => old && { ...old, pages: old.pages.map((p) => ({ ...p, messages: p.messages.map((m) => (m.id === id ? { ...m, reactions } : m)) })) });
/** Shown at once, and put right by the server's answer. */
export async function react(m: ChatMessage, sign: string) {
  const me = currentUser();
  if (!me || !m.id) return;
  const before = m.reactions ?? [];
  onReactions(m.chat, m.id, [...before.filter((r) => r.user !== me.id), ...(sign ? [{ user: me.id, sign }] : [])]);
  try {
    onReactions(m.chat, m.id, await api<Reaction[]>(`/api/messages/${m.id}/react/`, { method: 'PUT', body: { sign } }));
  } catch {
    onReactions(m.chat, m.id, before);
  }
}

/** How much of a file has gone, by message. */
export const useProgress = create<Record<string, number>>(() => ({}));

/** Written messages go out one after another, so they arrive in the order they were written. */
let line: Promise<unknown> = Promise.resolve();
function inOrder<T>(work: () => Promise<T>) {
  const next = line.then(work, work);
  line = next.catch(() => undefined);
  return next;
}

/** Files go one after another too, but words do not wait for a long video. */
let files: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>) {
  const next = files.then(work, work);
  files = next.catch(() => undefined);
  return next;
}

export async function say(chat: string, text: string, again?: ChatMessage, file?: Picked) {
  const me = currentUser();
  if (!me) return;
  const m: ChatMessage = {
    id: 0, client_id: again?.client_id ?? randomUUID(), chat, sender: me.id, sender_name: me.name, text, created_at: new Date().toISOString(),
    media: again?.media ?? file?.kind ?? '', media_width: again?.media_width ?? file?.width ?? 0, media_height: again?.media_height ?? file?.height ?? 0,
    media_seconds: again?.media_seconds ?? file?.seconds ?? 0, media_name: again?.media_name ?? file?.name ?? '', media_size: again?.media_size ?? file?.size ?? 0,
    uri: again?.uri ?? file?.uri,
  };
  typedAt = 0; // the next letter shows at once
  if (again) drop(again);
  place({ ...m, local: 'sending' });
  try {
    let sent: ChatMessage;
    if (m.media) {
      const q = new URLSearchParams({
        client_id: m.client_id, text, width: String(Math.round(m.media_width)), height: String(Math.round(m.media_height)), seconds: String(m.media_seconds),
        ...(m.media === 'file' && { as_file: '1', name: m.media_name.slice(0, 150) }),
      });
      sent = await inTurn(() => upload<ChatMessage>(`/api/chats/${chat}/media/?${q.toString()}`, m.uri!, (part) => useProgress.setState({ [m.client_id]: part })));
      if (m.media === 'photo') cache.setQueryData(['media', sent.id], m.uri); // no need to fetch our own photo back
    } else sent = await inOrder(() => api<ChatMessage>(`/api/chats/${chat}/`, { method: 'POST', body: { client_id: m.client_id, text } }));
    arrive(sent);
  } catch (e) {
    const status = e instanceof ApiError ? e.status : 0;
    place({ ...m, local: 'failed', problem: status === 413 ? 'too_large' : status === 415 ? 'not_supported' : status === 410 ? 'gone' : undefined });
  }
}

/** Takes a message that was never sent out of the list. */
export function drop(m: ChatMessage) {
  cache.setQueryData<Pages>(['chat', m.chat], (old) =>
    old && { ...old, pages: old.pages.map((p) => ({ ...p, messages: p.messages.filter((x) => x.client_id !== m.client_id) })) },
  );
}

const mediaLink = async (id: number) => API_URL + (await api<{ path: string }>(`/api/messages/${id}/media/`)).path;
/** An address the player or image can open. It works for two hours, so it is asked for again after one. */
export const useMedia = (m: ChatMessage) =>
  useQuery({
    queryKey: ['media', m.id], enabled: !!m.media && m.media !== 'file' && m.id > 0, staleTime: 3600000, gcTime: 3600000, meta: { keep: false }, retry: 1,
    queryFn: () => mediaLink(m.id),
  });
export const fileLink = (m: ChatMessage) => mediaLink(m.id);

export function markRead(chat: string, id: number) {
  patchChat(chat, { unread: 0 });
  if (!signal({ type: 'read', chat, id })) void api(`/api/chats/${chat}/read/`, { method: 'POST' }).catch(() => undefined);
}

let typedAt = 0;
let typedIn = '';
/** Tells the others, at most every three seconds. */
export function typing(chat: string) {
  if (Date.now() - typedAt < 2500 && typedIn === chat) return;
  typedAt = Date.now();
  typedIn = chat;
  signal({ type: 'typing', chat });
}
/** Who is writing, by conversation. */
export const useTyping = create<Record<string, Typist | undefined>>(() => ({}));
export interface Typist { id: number; name: string }
const timers: Record<string, ReturnType<typeof setTimeout>> = {};
export function onTyping(chat: string, who?: Typist) {
  clearTimeout(timers[chat]);
  if (who?.id !== useTyping.getState()[chat]?.id) useTyping.setState({ [chat]: who });
  if (who) timers[chat] = setTimeout(() => useTyping.setState({ [chat]: undefined }), 5000);
}

/** The conversation on screen, so its new messages need no pop-up. */
export const open: { chat: string | null } = { chat: null };
