import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { useSave } from '@/components/Form';
import { Blank, Button, Field, Notice, Section, Text, errorText, useStyles } from '@/components/ui';
import { api } from '@/lib/api';
import { money, useT, when } from '@/lib/i18n';
import { cache, useCash } from '@/lib/queries';
import { useColors } from '@/lib/theme';

export default function CashScreen() {
  const color = useColors();
  const styles = useStyles();
  const tr = useT();
  const q = useCash();
  const [open, setOpen] = useState<number | null>(null);
  const holding = q.data?.drivers.filter((d) => Number(d.held) > 0) ?? [];

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
      {!q.data ? (
        <Blank loading={q.isPending} error={q.error} onRetry={q.refetch} />
      ) : (
        <>
          <Section title={tr('cash.held')}>
            <View style={styles.card}>
              {holding.length ? (
                holding.map((d) => (
                  <View key={d.id} style={{ padding: 16, gap: 12, borderBottomWidth: 1, borderColor: color.line }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text weight={600}>{d.name}</Text>
                      <Text size="big" weight={700}>{money(d.held)}</Text>
                    </View>
                    {open === d.id ? (
                      <Receive driver={d.id} held={d.held} onDone={() => setOpen(null)} />
                    ) : (
                      <Button kind="plain" icon="cash-plus" label={tr('cash.receive')} onPress={() => setOpen(d.id)} />
                    )}
                  </View>
                ))
              ) : (
                <Blank loading={false} text={tr('cash.none')} />
              )}
            </View>
          </Section>
          <Section title={tr('cash.history')}>
            <View style={styles.card}>
              {q.data.history.length ? (
                q.data.history.map((h) => (
                  <View key={h.id} style={{ padding: 16, borderBottomWidth: 1, borderColor: color.line }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
                      <Text weight={600} style={{ flex: 1 }}>{h.driver_name}</Text>
                      <Text weight={600}>{money(h.amount)}</Text>
                    </View>
                    <Text size="small" tint={color.soft}>{[when(h.created_at), h.received_by_name && tr('cash.by', { name: h.received_by_name }), h.note].filter(Boolean).join(', ')}</Text>
                  </View>
                ))
              ) : (
                <Blank loading={false} text={tr('cash.empty')} />
              )}
            </View>
          </Section>
        </>
      )}
    </ScrollView>
  );
}

function Receive({ driver, held, onDone }: { driver: number; held: string; onDone: () => void }) {
  const tr = useT();
  const save = useSave();
  const [amount, setAmount] = useState(held.replace(/\.00$/, ''));
  const [note, setNote] = useState('');
  const go = () =>
    save.run(async () => {
      await api('/api/cash/', { method: 'POST', body: { driver, amount: amount.replace(/,/g, '').trim(), note: note.trim() } });
      void cache.invalidateQueries({ queryKey: ['overview'] });
      await cache.invalidateQueries({ queryKey: ['cash'] });
      onDone();
    });
  return (
    <View style={{ gap: 12 }}>
      <Field label={tr('cash.amount')} value={amount} onChangeText={setAmount} error={save.field('amount')} keyboardType="decimal-pad" />
      <Field label={tr('cash.note')} value={note} onChangeText={setNote} maxLength={255} />
      {!!save.error && !save.field('amount') && <Notice tone="bad" text={errorText(save.error)} />}
      <Button label={tr('cash.save')} busy={save.busy} disabled={!amount.trim()} onPress={go} />
    </View>
  );
}
