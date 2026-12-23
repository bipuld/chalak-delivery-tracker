import { FlatList, RefreshControl } from 'react-native';

import { TripRow } from '@/components/TripRow';
import { Blank } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { useTrips } from '@/lib/queries';

export default function MyTrips() {
  const tr = useT();
  const q = useTrips();
  return (
    <FlatList
      data={q.rows} keyExtractor={(t) => t.id} renderItem={({ item }) => <TripRow trip={item} />}
      refreshControl={<RefreshControl refreshing={q.isRefetching && !q.isFetchingNextPage} onRefresh={() => void q.refetch()} />}
      onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage()}
      ListEmptyComponent={<Blank loading={q.isPending} error={q.error} onRetry={q.refetch} text={tr('trips.empty')} />}
    />
  );
}
