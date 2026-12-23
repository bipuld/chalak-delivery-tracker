import { useLocalSearchParams } from 'expo-router';

import { Chat } from '@/components/Chat';
import { Blank } from '@/components/ui';
import { useThreads } from '@/lib/chat';

export default function ChatScreen() {
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  const q = useThreads();
  const thread = q.data?.threads.find((x) => x.driver === id);
  if (!thread) return <Blank loading={q.isPending} error={q.error} onRetry={q.refetch} />;
  return <Chat driver={id} name={thread.name} offset={90} />;
}
