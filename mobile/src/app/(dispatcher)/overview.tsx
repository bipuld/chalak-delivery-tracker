import { router, type Href } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { Board } from '@/components/Board';
import { FleetMap } from '@/components/FleetMap';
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

  return (
    <ScrollView
      contentContainerStyle={wide ? styles.widePage : styles.page}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
    >
      {/* The road sign: where we are, and how today is going. */}
      <View style={{ backgroundColor: color.sign, borderRadius: 22, padding: 5 }}>
        <View style={{ borderRadius: 18, borderWidth: 2.5, borderColor: color.onSign, padding: wide ? 24 : 18, gap: 20 }}>
          <View style={{ flexDirection: wide ? 'row' : 'column', justifyContent: 'space-between', gap: 16 }}>
            <View style={{ flexShrink: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: connected ? color.lane : color.signSoft }} />
                <Text size="small" weight={600} tint={color.signSoft}>{connected ? tr('home.live') : tr('call.again')}</Text>
              </View>
              <Text weight={800} tint={color.onSign} style={{ fontSize: wide ? 38 : 30, lineHeight: wide ? 48 : 40 }}>{user?.company_name}</Text>
            </View>
            <Button kind="lane" icon="plus" label={tr('delivery.new')} onPress={() => router.push('/delivery/new')} style={{ alignSelf: wide ? 'center' : 'stretch' }} />
          </View>
          {o && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 16, borderTopWidth: 1, borderColor: color.signLine, paddingTop: 18 }}>
              <Figure wide={wide} label={tr('home.onDuty')} value={digits(String(o.on_duty))} to="/map" />
              <Figure wide={wide} label={tr('home.open')} value={digits(String(o.open))} to="/deliveries" />
              <Figure wide={wide} label={tr('home.way')} value={digits(String(o.on_the_way))} to="/deliveries" />
              <Figure wide={wide} label={tr('home.delivered')} value={digits(String(o.delivered_today))} to="/reports" />
              <Figure wide={wide} label={tr('home.failed')} value={digits(String(o.failed_today))} to="/reports" />
              <Figure wide={wide} label={tr('home.cash')} value={money(o.cash_held)} to="/cash" />
            </View>
          )}
        </View>
      </View>

      {!o ? (
        <Blank loading={q.isPending} error={q.error} onRetry={q.refetch} />
      ) : (
        <View style={{ flexDirection: wide ? 'row' : 'column', gap: wide ? 20 : 24 }}>
          <View style={{ height: wide ? 440 : 260, flex: wide ? 1.7 : undefined, borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: color.line }}>
            <FleetMap />
          </View>
          <View style={{ flex: wide ? 1 : undefined, gap: 16 }}>
            {toCheck > 0 && (
              <Pressable accessibilityRole="button" onPress={() => router.push('/team')} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: color.lanePale, borderRadius: 14, padding: 14 }}>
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

function Figure({ label, value, to, wide }: { label: string; value: string; to: Href; wide: boolean }) {
  const color = useColors();
  return (
    <Pressable onPress={() => router.push(to)} accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} style={({ pressed }) => ({ width: wide ? '16.66%' : '50%', paddingRight: 10, opacity: pressed ? 0.6 : 1 })}>
      <Text weight={800} tint={color.onSign} numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: wide ? 32 : 25, lineHeight: wide ? 42 : 34 }}>{value}</Text>
      <Text size="small" tint={color.signSoft}>{label}</Text>
    </Pressable>
  );
}
