import { Stack, useLocalSearchParams } from 'expo-router';

import { Chat } from '@/components/Chat';
import { Blank } from '@/components/ui';
import { useChats } from '@/lib/chat';
import { useT } from '@/lib/i18n';

export default function ChatScreen() {
  const tr = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useChats();
  const chat = q.data?.chats.find((c) => c.key === id);
  return (
    <>
      <Stack.Screen options={{ title: chat ? (chat.kind === 'team' ? tr('chat.team') : chat.name) : '' }} />
      {chat ? <Chat key={chat.key} chat={chat} offset={90} bare /> : <Blank loading={q.isPending} error={q.error} onRetry={q.refetch} text={tr('chat.nobody')} />}
    </>
  );
}
