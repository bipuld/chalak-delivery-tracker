import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';

import { DeliveryRow } from '@/components/DeliveryRow';
import { Blank, Button, Choice, Field, Notice, errorText } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { useDeliveries } from '@/lib/queries';

export default function Deliveries() {
  const tr = useT();
  const [status, setStatus] = useState<'open' | 'closed'>('open');
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), 300);
    return () => clearTimeout(timer);
  }, [typed]);
  const q = useDeliveries(status, search);

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={q.rows} keyExtractor={(d) => String(d.id)} renderItem={({ item }) => <DeliveryRow d={item} />}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={q.isRefetching && !q.isFetchingNextPage} onRefresh={() => void q.refetch()} />}
        onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage()}
        ListHeaderComponent={
          <View style={{ paddingHorizontal: 20, paddingBottom: 14, gap: 12 }}>
            <Choice
              value={status} onChange={setStatus}
              options={[{ value: 'open', label: tr('list.open') }, { value: 'closed', label: tr('list.closed') }]}
            />
            <Field label={tr('list.search')} value={typed} onChangeText={setTyped} autoCorrect={false} returnKeyType="search" />
            {!!q.error && q.rows.length > 0 && <Notice tone="bad" text={errorText(q.error)} />}
          </View>
        }
        ListEmptyComponent={
          <Blank
            loading={q.isPending} error={q.error} onRetry={q.refetch}
            text={search ? tr('list.noMatch', { q: search }) : tr(status === 'open' ? 'list.emptyOpen' : 'list.emptyClosed')}
          />
        }
        contentContainerStyle={{ paddingBottom: 24 }}
      />
      <View style={{ padding: 14 }}>
        <Button icon="plus" label={tr('delivery.new')} onPress={() => router.push('/delivery/new')} />
      </View>
    </View>
  );
}
