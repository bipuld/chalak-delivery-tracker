import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';

import { DeliveryRow, DeliveryTableHead, DeliveryTableRow } from '@/components/DeliveryRow';
import { Blank, Button, Choice, Field, Notice, errorText } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { useDeliveries, useDrivers } from '@/lib/queries';
import { useWide } from '@/lib/wide';

export default function Deliveries() {
  const tr = useT();
  const [status, setStatus] = useState<'open' | 'closed'>('open');
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), 300);
    return () => clearTimeout(timer);
  }, [typed]);
  const [driver, setDriver] = useState<number | null>(null);
  const wide = useWide();
  const drivers = useDrivers(wide);
  const q = useDeliveries(status, search, driver);

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={q.rows} keyExtractor={(d) => String(d.id)} renderItem={({ item }) => (wide ? <DeliveryTableRow d={item} /> : <DeliveryRow d={item} />)}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={q.isRefetching && !q.isFetchingNextPage} onRefresh={() => void q.refetch()} />}
        onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage()}
        ListHeaderComponent={
          <View>
          <View style={{ paddingHorizontal: 20, paddingVertical: 14, gap: 12 }}>
            {wide && <Actions wide />}
            <Choice
              value={status} onChange={setStatus}
              options={[{ value: 'open', label: tr('list.open') }, { value: 'closed', label: tr('list.closed') }]}
            />
            {wide && drivers.data && (
              <Choice<number | null>
                value={driver} onChange={setDriver}
                options={[{ value: null, label: tr('list.all') }, ...drivers.data.filter((d) => d.is_active).map((d) => ({ value: d.id, label: d.name }))]}
              />
            )}
            <Field label={tr('list.search')} value={typed} onChangeText={setTyped} autoCorrect={false} returnKeyType="search" />
            {!!q.error && q.rows.length > 0 && <Notice tone="bad" text={errorText(q.error)} />}
          </View>
          {wide && q.rows.length > 0 && <DeliveryTableHead />}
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
      {!wide && <Actions />}
    </View>
  );
}

function Actions({ wide = false }: { wide?: boolean }) {
  const tr = useT();
  const main = <Button key="new" icon="plus" label={tr('delivery.new')} style={wide ? undefined : { flex: 1 }} onPress={() => router.push('/delivery/new')} />;
  const list = <Button key="import" kind="plain" icon="file-upload-outline" label={tr('import.title')} style={wide ? undefined : { flex: 1 }} onPress={() => router.push('/delivery/import')} />;
  return <View style={{ flexDirection: 'row', gap: 10, padding: wide ? 0 : 14 }}>{wide ? [main, list] : [list, main]}</View>;
}
