import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { CashBar, GiveCash, HandoverCard } from '@/components/Cash';
import { Avatar, Blank, Button, Section, Text, useStyles } from '@/components/ui';
import { useSession } from '@/lib/api';
import { money, useT } from '@/lib/i18n';
import { useCash, useMyCash } from '@/lib/queries';
import { useColors } from '@/lib/theme';

export default function CashScreen() {
  return useSession((s) => s.user?.role) === 'driver' ? <DriverCash /> : <OfficeCash />;
}

function DriverCash() {
  const tr = useT();
  const color = useColors();
  const styles = useStyles();
  const q = useMyCash();
  const [giving, setGiving] = useState(false);
  const p = q.data;
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
      {!p ? <Blank loading={q.isPending} error={q.error} onRetry={q.refetch} /> : (
        <>
          <View style={{ backgroundColor: color.sky, borderRadius: 32, padding: 22, gap: 2 }}>
            <Text weight={600} tint={color.onTile}>{tr('cash.mine')}</Text>
            <Text weight={800} tint={color.onTile} style={{ fontSize: 44, lineHeight: 58, letterSpacing: -1.2 }}>{money(p.held)}</Text>
            <Text size="small" tint={color.onTile}>{tr('cash.mineHint')}</Text>
          </View>
          {Number(p.held) > 0 && (
            <View style={[styles.card, { padding: 18, gap: 16 }]}>
              <CashBar p={p} />
              {giving ? <GiveCash p={p} office={false} onDone={() => setGiving(false)} /> : Number(p.free) > 0 && <Button kind="lane" icon="hand-coin-outline" label={tr('cash.giveNow')} onPress={() => setGiving(true)} />}
            </View>
          )}
          <Button kind="plain" icon="receipt-text-outline" label={tr('cash.ledger')} onPress={() => router.push('/cash-book')} />
          {p.history.length > 0 && <Section title={tr('cash.history')}>{p.history.map((h) => <HandoverCard key={`${h.id}${h.status}`} h={h} office={false} />)}</Section>}
        </>
      )}
    </ScrollView>
  );
}

function OfficeCash() {
  const tr = useT();
  const color = useColors();
  const styles = useStyles();
  const q = useCash();
  const [open, setOpen] = useState<number | null>(null);
  const d = q.data;
  const holding = d?.drivers.filter((x) => Number(x.held) > 0).sort((a, b) => Number(b.held) - Number(a.held)) ?? [];
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
      {!d ? <Blank loading={q.isPending} error={q.error} onRetry={q.refetch} /> : (
        <>
          <View style={{ backgroundColor: color.sky, borderRadius: 32, padding: 22, gap: 2 }}>
            <Text weight={600} tint={color.onTile}>{tr('cash.held')}</Text>
            <Text weight={800} tint={color.onTile} style={{ fontSize: 44, lineHeight: 58, letterSpacing: -1.2 }}>{money(d.total)}</Text>
            {d.today.map((t) => <Text key={t.id} size="small" tint={color.onTile}>{tr('cash.todayBy', { name: t.name, amount: money(t.amount) })}</Text>)}
          </View>
          {d.waiting.length > 0 && <Section title={tr('cash.toConfirm')}>{d.waiting.map((h) => <HandoverCard key={h.id} h={h} office />)}</Section>}
          {d.objections.length > 0 && <Section title={tr('cash.objections')}>{d.objections.map((h) => <HandoverCard key={h.id} h={h} office />)}</Section>}
          <Section title={tr('cash.drivers')}>
            {holding.length ? holding.map((p) => (
              <View key={p.id} style={[styles.card, { padding: 18, gap: 16 }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Avatar id={p.id} name={p.name} size={52} />
                  <View style={{ flex: 1 }}>
                    <Text size="big" weight={700}>{p.name}</Text>
                    <Text size="small" tint={p.active ? color.soft : color.red}>{p.active ? tr('cash.owes', { amount: money(p.held) }) : tr('team.off')}</Text>
                  </View>
                </View>
                <CashBar p={p} />
                {open === p.id ? <GiveCash p={p} office onDone={() => setOpen(null)} /> : (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {Number(p.free) > 0 && <Button icon="cash-plus" label={tr('cash.receive')} style={{ flexGrow: 1 }} onPress={() => setOpen(p.id)} />}
                    <Button kind="plain" icon="receipt-text-outline" label={tr('cash.ledger')} style={{ flexGrow: 1 }} onPress={() => router.push({ pathname: '/cash-book', params: { driver: String(p.id) } })} />
                  </View>
                )}
              </View>
            )) : <View style={styles.card}><Blank loading={false} text={tr('cash.none')} /></View>}
          </Section>
          <Section title={tr('cash.history')}>
            {d.history.length ? d.history.map((h) => <HandoverCard key={`${h.id}${h.status}`} h={h} office />) : <View style={styles.card}><Blank loading={false} text={tr('cash.empty')} /></View>}
          </Section>
        </>
      )}
    </ScrollView>
  );
}
