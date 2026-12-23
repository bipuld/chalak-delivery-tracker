import { Stack, router, useLocalSearchParams } from 'expo-router';
import { FlatList, Pressable, View } from 'react-native';

import { CashBar } from '@/components/Cash';
import { Blank, Icon, Text, useStyles } from '@/components/ui';
import { money, useT, when } from '@/lib/i18n';
import { useCashBook } from '@/lib/queries';
import { useColors } from '@/lib/theme';

/** Every line of a driver's cash, with what was left after it. */
export default function CashBook() {
  const tr = useT();
  const color = useColors();
  const styles = useStyles();
  const { driver } = useLocalSearchParams<{ driver?: string }>();
  const q = useCashBook(driver);
  if (!q.data) return <Blank loading={q.isPending} error={q.error} onRetry={q.refetch} />;
  return (
    <FlatList
      data={q.data.rows} keyExtractor={(e) => String(e.id)} contentContainerStyle={[styles.page, { gap: 8 }]}
      ListHeaderComponent={
        <>
          <Stack.Screen options={{ title: `${tr('cash.ledger')}, ${q.data.name}` }} />
          <View style={[styles.card, { padding: 18, marginBottom: 10 }]}><CashBar p={q.data} /></View>
        </>
      }
      renderItem={({ item: e }) => {
        const plus = Number(e.amount) > 0;
        const words = e.kind === 'collected' ? tr('cash.from', { name: e.customer || '-' }) : e.kind === 'handed_over' ? tr('cash.gaveTo', { name: e.by || '-' }) : tr('cash.corrected', { name: e.by || '-' });
        return (
          <Pressable
            disabled={e.delivery == null} onPress={() => router.push({ pathname: '/delivery/[id]', params: { id: String(e.delivery) } })}
            style={[styles.card, { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 20 }]}
          >
            <Icon name={e.kind === 'collected' ? 'cash-plus' : e.kind === 'handed_over' ? 'hand-coin-outline' : 'undo'} tint={e.kind === 'handed_over' ? color.green : color.text} />
            <View style={{ flex: 1 }}>
              <Text weight={600} numberOfLines={1}>{words}</Text>
              <Text size="small" tint={color.soft} numberOfLines={2}>{[when(e.created_at), e.note].filter(Boolean).join(', ')}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text weight={700} tint={plus ? color.text : color.green}>{`${plus ? '+' : ''}${money(e.amount)}`}</Text>
              <Text size="small" tint={color.soft}>{tr('cash.leftAfter', { amount: money(e.left) })}</Text>
            </View>
          </Pressable>
        );
      }}
      ListEmptyComponent={<View style={styles.card}><Blank loading={false} text={tr('cash.bookEmpty')} /></View>}
    />
  );
}
