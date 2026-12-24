import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';

import { Board } from '@/components/Board';
import { DeliveryRow, DeliveryTableHead, DeliveryTableRow } from '@/components/DeliveryRow';
import { Blank, Button, Choice, Field, Notice, errorText } from '@/components/ui';
import { useT, type Key } from '@/lib/i18n';
import { useDeliveries, useDrivers } from '@/lib/queries';
import { useWide } from '@/lib/wide';

type Show = 'open' | 'pending' | 'on_the_way' | 'late' | 'check' | 'closed';
const shows: Record<Show, Key> = { open: 'list.open', pending: 'home.unassigned', on_the_way: 'home.way', late: 'cat.late', check: 'list.check', closed: 'list.closed' };

export default function Deliveries() {
  const tr = useT();
  // Opened from the home screen, it shows what was tapped there.
  const { show } = useLocalSearchParams<{ show?: string }>();
  const [status, setStatus] = useState<Show>('open');
  useEffect(() => {
    if (!show) return;
    setStatus(show in shows ? (show as Show) : 'open');
    router.setParams({ show: undefined });
  }, [show]);
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), 300);
    return () => clearTimeout(timer);
  }, [typed]);
  const [driver, setDriver] = useState<number | null>(null);
  const wide = useWide();
  const [view, setView] = useState<'board' | 'table'>('board');
  const drivers = useDrivers(wide);
  const q = useDeliveries(status, search, driver);

  const board = wide && view === 'board' && status === 'open';
  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={board ? [] : q.rows} keyExtractor={(d) => String(d.id)} renderItem={({ item }) => (wide ? <DeliveryTableRow d={item} /> : <DeliveryRow d={item} />)}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={q.isRefetching && !q.isFetchingNextPage} onRefresh={() => void q.refetch()} />}
        onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage()}
        ListHeaderComponent={
          <View>
          <View style={{ paddingHorizontal: 20, paddingVertical: 14, gap: 12 }}>
            {wide && <Actions wide />}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 28, rowGap: 10 }}>
              {wide && status === 'open' && (
                <Choice value={view} onChange={setView} options={[{ value: 'board', label: tr('list.board') }, { value: 'table', label: tr('list.table') }]} />
              )}
              <Choice
                value={status} onChange={setStatus}
                options={(Object.keys(shows) as Show[]).map((s) => ({ value: s, label: tr(shows[s]) }))}
              />
              {wide && drivers.data && (
                <Choice<number | null>
                  value={driver} onChange={setDriver}
                  options={[{ value: null, label: tr('list.all') }, ...drivers.data.filter((d) => d.is_active).map((d) => ({ value: d.id, label: d.name }))]}
                />
              )}
            </View>
            <Field bare label={tr('list.search')} accessibilityLabel={tr('list.search')} placeholder={tr('list.search')} value={typed} onChangeText={setTyped} autoCorrect={false} returnKeyType="search" />
            {!!q.error && q.rows.length > 0 && <Notice tone="bad" text={errorText(q.error)} />}
          </View>
          {wide && !board && q.rows.length > 0 && <DeliveryTableHead />}
          </View>
        }
        ListEmptyComponent={
          board && q.rows.length ? <View style={{ paddingHorizontal: 20 }}><Board rows={q.rows} /></View> : <Blank
            loading={q.isPending} error={q.error} onRetry={q.refetch}
            text={search ? tr('list.noMatch', { q: search }) : tr(status === 'check' ? 'list.emptyCheck' : status === 'closed' ? 'list.emptyClosed' : 'list.emptyOpen')}
          />
        }
        contentContainerStyle={{ paddingBottom: 24 }}
      />
      {!wide && <Actions />}
    </View>
  );
}

function Actions({ wide = false }: { wide?: boolean }) {
  const tr = useT();
  const main = <Button key="new" kind="lane" icon="plus" label={tr('delivery.new')} style={wide ? undefined : { flex: 1 }} onPress={() => router.push('/delivery/new')} />;
  const list = <Button key="import" kind="plain" icon="file-upload-outline" label={tr('import.title')} style={wide ? undefined : { flex: 1 }} onPress={() => router.push('/delivery/import')} />;
  return <View style={{ flexDirection: 'row', gap: 10, padding: wide ? 0 : 14 }}>{wide ? [main, list] : [list, main]}</View>;
}
