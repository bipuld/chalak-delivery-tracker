import { router } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { TripRow } from '@/components/TripRow';
import { Invitations } from '@/components/Invitations';
import { IdentityTag } from '@/components/identity';
import { Avatar, Blank, Button, Icon, Plate, Section, Text, useStyles } from '@/components/ui';
import { Vehicle } from '@/components/Vehicle';
import { phoneText } from '@/lib/region';
import { useT } from '@/lib/i18n';
import { useWide } from '@/lib/wide';
import { useAuthOptions, useDrivers, useTrips, useVehicles } from '@/lib/queries';
import { useColors } from '@/lib/theme';

export default function Team() {
  const color = useColors();
  const styles = useStyles();
  const tr = useT();
  const drivers = useDrivers();
  const vehicles = useVehicles();
  const trips = useTrips();
  const wide = useWide();
  const byMail = useAuthOptions().data?.email;
  const box = styles.card;

  return (
    <ScrollView
      contentContainerStyle={wide ? styles.widePage : styles.page}
      refreshControl={
        <RefreshControl
          refreshing={drivers.isRefetching || vehicles.isRefetching}
          onRefresh={() => void Promise.all([drivers.refetch(), vehicles.refetch(), trips.refetch()])}
        />
      }
    >
      <View style={{ flexDirection: wide ? 'row' : 'column', gap: 28 }}>
      <View style={{ flex: wide ? 1 : undefined }}>
      <Section title={tr('team.drivers')}>
        <View style={box}>
          {drivers.data?.length ? (
            drivers.data.map((d) => (
              <View key={d.id} style={[styles.row, { paddingRight: 6 }]}>
                <Pressable accessibilityRole="button" accessibilityLabel={tr('person.open', { name: d.name })} onPress={() => router.push({ pathname: '/person/[id]', params: { id: String(d.id) } })}><Avatar id={d.id} name={d.name} /></Pressable>
                <Pressable
                  accessibilityRole="button" style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}
                  onPress={() => router.push({ pathname: '/driver-form', params: { id: String(d.id) } })}
                >
                  <View style={{ flex: 1 }}>
                    <Text weight={700} numberOfLines={1} tint={d.is_active ? color.text : color.soft}>{d.name}</Text>
                    <Text size="small" tint={color.soft} numberOfLines={1}>{d.is_active ? phoneText(d.phone) : tr('team.off')}</Text>
                  </View>
                </Pressable>
                <Pressable
                  accessibilityRole="button" accessibilityLabel={`${tr('id.review')}, ${d.name}, ${tr(`id.${d.identity}`)}`} style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 8 }}
                  onPress={() => router.push({ pathname: '/identity-check/[id]', params: { id: String(d.id) } })}
                >
                  <IdentityTag state={d.identity} />
                </Pressable>
              </View>
            ))
          ) : (
            <Blank loading={drivers.isPending} error={drivers.error} onRetry={drivers.refetch} text={tr('team.noDrivers')} />
          )}
        </View>
        <Invitations />
        <Button kind="plain" icon="cash-multiple" label={tr('home.cashLink')} onPress={() => router.push('/cash')} />
        {!byMail && <Button kind="plain" icon="account-plus-outline" label={tr('team.addDriver')} onPress={() => router.push('/driver-form')} />}
      </Section>

      </View>
      <View style={{ flex: wide ? 1 : undefined }}>
      <Section title={tr('team.vehicles')}>
        <View style={box}>
          {vehicles.data?.length ? (
            vehicles.data.map((v) => (
              <Pressable key={v.id} accessibilityRole="button" style={styles.row} onPress={() => router.push({ pathname: '/vehicle-form', params: { id: String(v.id) } })}>
                <Vehicle kind={v.kind} width={84} faded={!v.active} style={{ marginVertical: -10, marginLeft: -8 }} />
                <View style={{ flex: 1, opacity: v.active ? 1 : 0.5 }}><Plate plate={v.plate} kind={v.kind} /></View>
                <Text size="small" tint={color.soft}>{v.active ? tr(`kind.${v.kind}`) : tr('team.off')}</Text>
                <Icon name="chevron-right" tint={color.soft} />
              </Pressable>
            ))
          ) : (
            <Blank loading={vehicles.isPending} error={vehicles.error} onRetry={vehicles.refetch} text={tr('team.noVehicles')} />
          )}
        </View>
        <Button kind="plain" icon="plus" label={tr('team.addVehicle')} onPress={() => router.push('/vehicle-form')} />
      </Section>

      </View>
      </View>
      <Section title={tr('trips.title')}>
        <View style={box}>
          {trips.rows.length ? (
            trips.rows.map((t) => <TripRow key={t.id} trip={t} showDriver />)
          ) : (
            <Blank loading={trips.isPending} error={trips.error} onRetry={trips.refetch} text={tr('trips.allEmpty')} />
          )}
        </View>
        {trips.hasNextPage && <Button kind="plain" label={tr('common.more')} busy={trips.isFetchingNextPage} onPress={() => void trips.fetchNextPage()} />}
      </Section>
    </ScrollView>
  );
}
