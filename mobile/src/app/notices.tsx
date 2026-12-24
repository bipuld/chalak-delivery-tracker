import { router, type Href } from 'expo-router';
import { useEffect } from 'react';
import { FlatList, Pressable } from 'react-native';

import { Blank, Text } from '@/components/ui';
import { api } from '@/lib/api';
import { useT, when } from '@/lib/i18n';
import { cache, useNotices } from '@/lib/queries';
import { useColors } from '@/lib/theme';

/** Where a notice without a delivery leads. */
const elsewhere: Record<string, Href> = {
  identity_new: '/team', reset_ask: '/team', new_device: '/team', fake_gps: '/map', identity_ok: '/identity', identity_no: '/identity',
};

const placeOf = (kind: string): Href | undefined => (kind.startsWith('cash') ? '/cash' : elsewhere[kind]);

export default function Notices() {
  const color = useColors();
  const tr = useT();
  const q = useNotices();
  const loaded = q.isSuccess;
  // Opening the list counts as reading it. Unread rows stay highlighted for this visit.
  useEffect(() => {
    if (!loaded) return;
    api('/api/notifications/read/', { method: 'POST' })
      .then(() => cache.setQueryData(['notices', 'unread'], { count: 0 }))
      .catch(() => undefined);
  }, [loaded]);
  return (
    <FlatList
      data={q.rows} keyExtractor={(n) => String(n.id)}
      onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage()}
      renderItem={({ item: n }) => (
        <Pressable
          accessibilityRole="button" disabled={n.delivery == null && !placeOf(n.kind)}
          onPress={() => router.push(n.delivery != null && !n.kind.startsWith('cash') ? { pathname: '/delivery/[id]', params: { id: String(n.delivery) } } : placeOf(n.kind)!)}
          style={{ paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: 1, borderColor: color.line, backgroundColor: n.read_at ? color.card : color.lanePale }}
        >
          <Text weight={600}>{n.title}</Text>
          <Text>{n.body}</Text>
          <Text size="small" tint={color.soft}>{when(n.created_at)}</Text>
        </Pressable>
      )}
      ListEmptyComponent={<Blank loading={q.isPending} error={q.error} onRetry={q.refetch} text={tr('notices.empty')} />}
    />
  );
}
