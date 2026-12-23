import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { CallHistory } from '@/components/CallHistory';
import { Chat } from '@/components/Chat';
import { Avatar, Blank, Count, Text, useStyles } from '@/components/ui';
import { useThreads } from '@/lib/chat';
import { useT, when } from '@/lib/i18n';
import { useColors } from '@/lib/theme';
import { useWide } from '@/lib/wide';

export default function Inbox() {
  const tr = useT();
  const color = useColors();
  const styles = useStyles();
  const wide = useWide();
  const q = useThreads();
  const [picked, setPicked] = useState<number | null>(null);
  const threads = q.data?.threads ?? [];
  const open = threads.find((x) => x.driver === picked);

  const list = (
    <ScrollView
      style={wide ? { width: 380, flexGrow: 0, backgroundColor: color.page, borderRightWidth: 1, borderColor: color.line } : undefined}
      contentContainerStyle={{ padding: wide ? 16 : 20, gap: 24 }}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
    >
      <View style={styles.card}>
        {threads.length ? (
          threads.map((x) => (
            <Pressable
              key={x.driver} accessibilityRole="button" accessibilityState={{ selected: wide && picked === x.driver }}
              onPress={() => (wide ? setPicked(x.driver) : router.push({ pathname: '/chat/[id]', params: { id: String(x.driver) } }))}
              style={({ pressed }) => [styles.row, { paddingVertical: 13, backgroundColor: wide && picked === x.driver ? color.mainPale : pressed ? color.press : color.card }]}
            >
              <Avatar name={x.name} on={x.on_duty > 0} />
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <Text weight={700} numberOfLines={1} style={{ flex: 1 }}>{x.name}</Text>
                  {x.last && <Text size="small" tint={color.soft}>{when(x.last.created_at)}</Text>}
                </View>
                <Text size="small" weight={x.unread ? 700 : 400} tint={x.unread ? color.text : color.soft} numberOfLines={1}>{x.last ? x.last.text || tr(x.last.media === 'video' ? 'chat.video' : 'chat.photo') : tr('chat.start')}</Text>
              </View>
              <Count n={x.unread} />
            </Pressable>
          ))
        ) : (
          <Blank loading={q.isPending} error={q.error} onRetry={q.refetch} text={tr('chat.nobody')} />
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
        {open ? <Chat key={open.driver} driver={open.driver} name={open.name} /> : <Blank loading={false} text={tr('chat.pick')} />}
      </View>
    </View>
  );
}
