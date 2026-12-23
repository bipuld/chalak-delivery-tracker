import { router } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { Board } from '@/components/Board';
import { FleetMap } from '@/components/FleetMap';
import { Greeting, inkOf, People, Tiles, usePhase } from '@/components/home';
import { Blank, Button, Icon, Section, Stars, Text, UrgentTag, useStyles, type IconName } from '@/components/ui';
import { useSession } from '@/lib/api';
import { digits, money, useT, type Key } from '@/lib/i18n';
import { useConnected } from '@/lib/live';
import { useDeliveries, useDrivers, useOverview } from '@/lib/queries';
import { useColors } from '@/lib/theme';
import type { Overview } from '@/lib/types';
import { useWide } from '@/lib/wide';

const reasonIcon: Record<Overview['attention'][number]['reason'], IconName> = {
  failed: 'alert-circle-outline', late: 'clock-alert-outline', unassigned: 'account-question-outline',
};
const reasonText: Record<Overview['attention'][number]['reason'], Key> = { failed: 'home.failedReason', late: 'home.late', unassigned: 'home.unassigned' };

export default function ControlRoom() {
  const tr = useT();
  const color = useColors();
  const styles = useStyles();
  const wide = useWide();
  const user = useSession((s) => s.user);
  const connected = useConnected();
  const q = useOverview();
  const open = useDeliveries('open', '');
  const toCheck = useDrivers().data?.filter((d) => d.identity === 'pending').length ?? 0;
  const o = q.data;
  const ink = inkOf(usePhase());

  return (
    <ScrollView
      contentContainerStyle={wide ? styles.widePage : { gap: 22, paddingBottom: 24 }}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
    >
      <Greeting>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
          <Button kind="lane" icon="plus" label={tr('delivery.new')} onPress={() => router.push('/delivery/new')} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: connected ? color.online : color.edge }} />
            <Text size="small" weight={600} tint={ink}>{connected ? user?.company_name : tr('call.again')}</Text>
          </View>
        </View>
      </Greeting>
      <People />
      <Tiles
        tiles={o ? [
          { label: 'home.onDuty', value: digits(String(o.on_duty)), icon: 'account-hard-hat-outline', look: 'sign', to: '/map' },
          { label: 'home.open', value: digits(String(o.open)), icon: 'package-variant-closed', look: 'lilac', to: '/deliveries' },
          { label: 'home.way', value: digits(String(o.on_the_way)), icon: 'truck-fast-outline', look: 'butter', to: '/deliveries' },
          { label: 'home.delivered', value: digits(String(o.delivered_today)), icon: 'check-circle-outline', look: 'mint', to: '/reports' },
          { label: 'home.failed', value: digits(String(o.failed_today)), icon: 'alert-circle-outline', look: 'rose', to: '/reports' },
          { label: 'home.cash', value: money(o.cash_held), icon: 'cash-multiple', look: 'sky', to: '/cash' },
        ] : null}
      />

      {!o ? (
        <View style={[styles.card, { marginHorizontal: wide ? 0 : 16 }]}><Blank loading={q.isPending} error={q.error} onRetry={q.refetch} /></View>
      ) : (
        <View style={{ flexDirection: wide ? 'row' : 'column', gap: wide ? 20 : 22, paddingHorizontal: wide ? 0 : 16 }}>
          <View style={{ height: wide ? 440 : 260, flex: wide ? 1.7 : undefined, borderRadius: 28, overflow: 'hidden' }}>
            <FleetMap />
          </View>
          <View style={{ flex: wide ? 1 : undefined, gap: 16 }}>
            {toCheck > 0 && (
              <Pressable accessibilityRole="button" onPress={() => router.push('/team')} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: color.lanePale, borderRadius: 22, padding: 16 }}>
                <Icon name="shield-account-outline" />
                <Text weight={600} style={{ flex: 1 }}>{tr('home.waiting', { n: toCheck })}</Text>
                <Icon name="chevron-right" />
              </Pressable>
            )}
            <Section title={tr('home.attention')}>
              <View style={styles.card}>
                {o.attention.length ? (
                  o.attention.slice(0, wide ? 5 : 8).map((a) => (
                    <Pressable
                      key={a.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/delivery/[id]', params: { id: String(a.id) } })}
                      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? color.press : color.card }]}
                    >
                      <Icon name={reasonIcon[a.reason]} tint={a.reason === 'unassigned' ? color.soft : color.red} />
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          <Text weight={700} numberOfLines={1} style={{ flexShrink: 1 }}>{a.customer_name}</Text>
                          {a.urgent && <UrgentTag />}
                        </View>
                        <Text size="small" tint={color.soft} numberOfLines={1}>{`${tr(reasonText[a.reason])}, ${a.address}`}</Text>
                      </View>
                      <Icon name="chevron-right" tint={color.soft} />
                    </Pressable>
                  ))
                ) : (
                  <Blank loading={false} text={tr('home.fine')} />
                )}
              </View>
            </Section>
            <View style={[styles.card, { padding: 16, gap: 6 }]}>
              <Text size="small" weight={600} tint={color.soft}>{tr('home.rating')}</Text>
              {o.rating ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <Text size="title" weight={800}>{digits(o.rating.toFixed(1))}</Text>
                  <Stars n={o.rating} />
                  <Text size="small" tint={color.soft}>{tr('home.ratings', { n: o.ratings })}</Text>
                </View>
              ) : (
                <Text>{tr('home.ratingNone')}</Text>
              )}
            </View>
          </View>
        </View>
      )}
      {wide && open.rows.length > 0 && (
        <Section title={tr('home.board')}>
          <Board rows={open.rows} short />
        </Section>
      )}
    </ScrollView>
  );
}
