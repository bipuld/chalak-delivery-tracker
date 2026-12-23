import { useInfiniteQuery, useQuery, type InfiniteData } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';

import { ApiError, api, currentUser, upload } from './api';
import { API_URL } from './config';
import type { Picked } from './photo';
import { cache } from './queries';
import type { ChatMessage, Thread } from './types';

interface Part { messages: ChatMessage[]; more: boolean }
type Pages = InfiniteData<Part, number>;

export const useThreads = () =>
  useQuery({ queryKey: ['threads'], refetchInterval: 60000, queryFn: () => api<{ unread: number; threads: Thread[] }>('/api/threads/') });

export const useMessages = (driver: number) =>
  useInfiniteQuery({
    queryKey: ['chat', driver], initialPageParam: 0, refetchInterval: 45000,
    queryFn: async ({ pageParam }) => {
      const part = await api<Part>(`/api/threads/${driver}/${pageParam ? `?before=${pageParam}` : ''}`);
      return pageParam ? part : { ...part, messages: [...newer(driver, part.messages), ...part.messages] };
    },
    getNextPageParam: (last) => (last.more ? last.messages.at(-1)?.id : undefined),
  });

/** What this device has and the answer lacks: messages not sent yet, or that came in while it was loading. */
function newer(driver: number, loaded: ChatMessage[]) {
  const known = new Set(loaded.map((m) => m.client_id));
  const have = cache.getQueryData<Pages>(['chat', driver])?.pages.flatMap((p) => p.messages) ?? [];
  return have.filter((m) => !known.has(m.client_id) && (m.local || m.id > (loaded[0]?.id ?? 0)));
}

/** Puts a message at its place, replacing the copy that was still on its way. */
export function place(m: ChatMessage) {
  cache.setQueryData<Pages>(['chat', m.driver], (old) => {
    if (!old) return m.sender === currentUser()?.id ? { pages: [{ messages: [m], more: false }], pageParams: [0] } : old;
    const pages = old.pages.map((p) => ({ ...p, messages: p.messages.filter((x) => x.client_id !== m.client_id) }));
    pages[0] = { ...pages[0], messages: [m, ...pages[0].messages] };
    return { ...old, pages };
  });
  if (!cache.getQueryData(['chat', m.driver])) void cache.invalidateQueries({ queryKey: ['chat', m.driver] });
}

export async function say(driver: number, text: string, again?: ChatMessage, file?: Picked) {
  const me = currentUser();
  if (!me) return;
  const m: ChatMessage = {
    id: 0, client_id: again?.client_id ?? randomUUID(), driver, sender: me.id, sender_name: me.name, text, created_at: new Date().toISOString(),
    media: again?.media ?? file?.kind ?? '', media_width: again?.media_width ?? file?.width ?? 0, media_height: again?.media_height ?? file?.height ?? 0,
    media_seconds: again?.media_seconds ?? file?.seconds ?? 0, uri: again?.uri ?? file?.uri,
  };
  place({ ...m, local: 'sending' });
  try {
    let sent: ChatMessage;
    if (m.media) {
      const q = new URLSearchParams({
        client_id: m.client_id, text, width: String(Math.round(m.media_width)), height: String(Math.round(m.media_height)), seconds: String(m.media_seconds),
      });
      sent = await upload<ChatMessage>(`/api/threads/${driver}/media/?${q.toString()}`, m.uri!);
      if (m.media === 'photo') cache.setQueryData(['media', sent.id], m.uri); // no need to fetch our own photo back
    } else sent = await api<ChatMessage>(`/api/threads/${driver}/`, { method: 'POST', body: { client_id: m.client_id, text } });
    place(sent);
    void cache.invalidateQueries({ queryKey: ['threads'] });
    void cache.invalidateQueries({ queryKey: ['chat', driver] });
  } catch (e) {
    const status = e instanceof ApiError ? e.status : 0;
    place({ ...m, local: 'failed', problem: status === 413 ? 'too_large' : status === 415 ? 'not_supported' : status === 410 ? 'gone' : undefined });
  }
}

/** Takes a message that was never sent out of the list. */
export function drop(m: ChatMessage) {
  cache.setQueryData<Pages>(['chat', m.driver], (old) =>
    old && { ...old, pages: old.pages.map((p) => ({ ...p, messages: p.messages.filter((x) => x.client_id !== m.client_id) })) },
  );
}

/** An address the player or image can open. It works for two hours, so it is asked for again after one. */
export const useMedia = (m: ChatMessage) =>
  useQuery({
    queryKey: ['media', m.id], enabled: !!m.media && m.id > 0, staleTime: 3600000, gcTime: 3600000, meta: { keep: false }, retry: 1,
    queryFn: async () => API_URL + (await api<{ path: string }>(`/api/messages/${m.id}/media/`)).path,
  });

export async function markRead(driver: number) {
  await api(`/api/threads/${driver}/read/`, { method: 'POST' }).catch(() => undefined);
  void cache.invalidateQueries({ queryKey: ['threads'] });
}

/** The conversation on screen, so its new messages need no pop-up. */
export const open: { driver: number | null } = { driver: null };
