import { View } from 'react-native';

import { useT } from '@/lib/i18n';
import { useColors } from '@/lib/theme';
import type { IdentityState } from '@/lib/types';
import { Icon, Text, type IconName } from './ui';

const icons: Record<IdentityState, IconName> = {
  none: 'shield-account-outline', pending: 'shield-sync-outline', verified: 'shield-check', rejected: 'shield-alert-outline',
};
export function IdentityTag({ state }: { state: IdentityState }) {
  const tr = useT();
  const color = useColors();
  const tint = { none: color.soft, pending: color.amber, verified: color.green, rejected: color.red }[state];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <Icon name={icons[state]} size={18} tint={tint} />
      <Text size="small" weight={700} tint={tint}>{tr(`id.${state}`)}</Text>
    </View>
  );
}
