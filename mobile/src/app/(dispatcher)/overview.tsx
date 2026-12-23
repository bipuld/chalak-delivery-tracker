import { router, type Href } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { Blank, Button, Icon, Section, Stars, Text, UrgentTag, color, styles, type IconName } from '@/components/ui';
import { useSession } from '@/lib/api';
import { digits, money, useT } from '@/lib/i18n';
import { useOverview } from '@/lib/queries';
import type { Overview } from '@/lib/types';
import { useWide } from '@/lib/wide';

export default function Home() {
  const tr = useT();
  const wide = useWide();
  const user = useSession((s) => s.user);
  const q = useOverview();
  const o = q.data;

  return (
    <ScrollView
      contentContainerStyle={wide ? styles.widePage : styles.page}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
    >
      <View style={{ backgroundColor: color.ink, borderRadius: 16, padding: wide ? 28 : 22, gap: 18 }}>
        <View>
          <Text tint="#C9D0D5">{user?.company_name}</Text>
          <Text size="title" weight={700} tint={color.white}>{tr('home.hello', { name: user?.name.split(' ')[0] ?? '' })}</Text>
        </View>
        <View style={{ flexDirection: wide ? 'row' : 'column', gap: 10 }}>
          <Button kind="gold" icon="plus" label={tr('delivery.new')} onPress={() => router.push('/delivery/new')} />
          <Button kind="plain" icon="map-outline" label={tr('home.seeMap')} onPress={() => router.push('/map')} />
        </View>
      </View>
      {!o ? (
        <Blank loading={q.isPending} error={q.error} onRetry={q.refetch} />
      ) : (
        <View style={{ flexDirection: wide ? 'row' : 'column', gap: 28 }}>
          <View style={{ flex: wide ? 1.2 : undefined }}><Numbers o={o} /></View>
          <View style={{ flex: wide ? 1 : undefined }}>
            <Section title={tr('home.attention')}>
              <View style={styles.card}>
                {o.attention.length ? (
                  o.attention.map((a) => (
                    <Pressable
                      key={a.id} accessibilityRole="button"
                      onPress={() => router.push({ pathname: '/delivery/[id]', params: { id: String(a.id) } })}
                      style={({ pressed }) => ({
                        flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderBottomWidth: 1, borderColor: color.line,
                        backgroundColor: pressed ? '#EDF0F2' : color.white,
                      })}
                    >
                      <Icon name={reasonIcon[a.reason]} tint={a.reason === 'unassigned' ? color.soft : color.red} />
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          <Text weight={600} style={{ flexShrink: 1 }}>{a.customer_name}</Text>
                          {a.urgent && <UrgentTag />}
                        </View>
                        <Text size="small" tint={color.soft}>
                          {`${tr(a.reason === 'failed' ? 'home.failedReason' : a.reason === 'late' ? 'home.late' : 'home.unassigned')}, ${a.address}`}
                        </Text>
                      </View>
                      <Icon name="chevron-right" tint={color.soft} />
                    </Pressable>
                  ))
                ) : (
                  <Blank loading={false} text={tr('home.fine')} />
                )}
              </View>
            </Section>
          </View>
        </View>
      )}
    </ScrollView>
  );
}

const reasonIcon: Record<Overview['attention'][number]['reason'], IconName> = {
  failed: 'alert-circle-outline', late: 'clock-alert-outline', unassigned: 'account-question-outline',
};

function Numbers({ o }: { o: Overview }) {
  const tr = useT();
  const n = (v: number) => digits(String(v));
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Tile icon="steering" label={tr('home.onDuty')} value={n(o.on_duty)} to="/map" />
        <Tile icon="package-variant-closed" label={tr('home.open')} value={n(o.open)} to="/deliveries" />
        <Tile icon="truck-fast-outline" label={tr('home.way')} value={n(o.on_the_way)} to="/deliveries" />
        <Tile icon="check-circle-outline" label={tr('home.delivered')} value={n(o.delivered_today)} to="/reports" />
        <Tile icon="alert-circle-outline" label={tr('home.failed')} value={n(o.failed_today)} to="/reports" />
        <Tile icon="cash-multiple" label={tr('home.cash')} value={money(o.cash_held)} to="/cash" />
      </View>
      <View style={[styles.card, { padding: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }]}>
        <Text weight={600}>{tr('home.rating')}</Text>
        {o.rating ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text size="big" weight={700}>{digits(o.rating.toFixed(1))}</Text>
            <Stars n={o.rating} />
            <Text size="small" tint={color.soft}>{tr('home.ratings', { n: o.ratings })}</Text>
          </View>
        ) : (
          <Text tint={color.soft}>{tr('home.ratingNone')}</Text>
        )}
      </View>
    </View>
  );
}

function Tile({ icon, label, value, to }: { icon: IconName; label: string; value: string; to: Href }) {
  return (
    <Pressable
      onPress={() => router.push(to)} accessibilityRole="button" accessibilityLabel={`${label}: ${value}`}
      style={({ pressed }) => [styles.card, { flexGrow: 1, flexBasis: '45%', padding: 16, gap: 4, opacity: pressed ? 0.6 : 1 }]}
    >
      <Icon name={icon} tint={color.soft} />
      <Text weight={700} numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 28, lineHeight: 38 }}>{value}</Text>
      <Text size="small" tint={color.soft}>{label}</Text>
    </Pressable>
  );
}
