import { Pressable, View } from 'react-native';

import { useSession } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useConnected } from '@/lib/live';
import { useAuthOptions, useLiveDrivers, usePeople } from '@/lib/queries';
import { useColors } from '@/lib/theme';
import type { Driver } from '@/lib/types';
import { Avatar, Icon, Text, vehicleIcon } from './ui';

/** Drivers to choose from, by face and name, with who is on duty now and on what. */
export function DriverPick({ drivers, value, onChange, none, disabled }: {
  drivers: Driver[]; value: number | null; onChange: (id: number | null) => void; none?: string; disabled?: boolean;
}) {
  const tr = useT();
  const color = useColors();
  const live = useLiveDrivers(useConnected()).data ?? [];
  const people = usePeople().data ?? [];
  const duty = (id: number) => live.find((x) => x.driver === id);
  const online = (id: number) => !!people.find((p) => p.id === id)?.online;
  const rank = (d: Driver) => (duty(d.id) ? 0 : online(d.id) ? 1 : 2);
  // Without a confirmed email address and identity nobody gets work, where the company asks for it.
  const must = useSession((s) => !!s.user?.must_verify);
  const byMail = useAuthOptions().data?.email;
  const rows = drivers.filter((d) => (!must || d.identity === 'verified') && (!byMail || d.email_verified)).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  const box = (on: boolean) => ({ pressed }: { pressed: boolean }) => ({
    flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12, padding: 12, borderRadius: 24, borderWidth: 2, flexGrow: 1, flexBasis: 240, opacity: disabled ? 0.5 : 1,
    borderColor: on ? color.main : color.card, backgroundColor: color.card, transform: [{ scale: pressed ? 0.98 : 1 }],
  });
  return (
    <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
      {none && (
        <Pressable accessibilityRole="radio" accessibilityState={{ checked: value === null }} disabled={disabled} onPress={() => onChange(null)} style={box(value === null)}>
          <View style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: color.press }}><Icon name="clock-outline" tint={color.soft} /></View>
          <Text weight={600} style={{ flex: 1 }}>{none}</Text>
          {value === null && <Icon name="check-circle" tint={color.green} />}
        </Pressable>
      )}
      {rows.map((d) => {
        const on = d.id === value;
        const now = duty(d.id);
        const state = now ? `${tr('person.onDuty')}, ${tr(`kind.${now.kind}`)}` : online(d.id) ? tr('chat.online') : tr('pick.off');
        return (
          <Pressable key={d.id} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${d.name}, ${state}`} disabled={disabled} onPress={() => onChange(d.id)} style={box(on)}>
            <Avatar id={d.id} name={d.name} size={48} on={online(d.id)} />
            <View style={{ flex: 1 }}>
              <Text weight={700} numberOfLines={1}>{d.name}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                {now && <Icon name={vehicleIcon[now.kind]} size={18} tint={color.green} />}
                <Text size="small" weight={now ? 600 : 400} tint={now ? color.green : color.soft} numberOfLines={1}>{state}</Text>
              </View>
            </View>
            {on && <Icon name="check-circle" tint={color.green} />}
          </Pressable>
        );
      })}
    </View>
  );
}
