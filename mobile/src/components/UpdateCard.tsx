import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCall } from '@/lib/calls';
import { useT } from '@/lib/i18n';
import { useColors } from '@/lib/theme';
import { getUpdate, later, useUpdate } from '@/lib/update';
import { Button, Text } from './ui';
import { Vehicle } from './Vehicle';

/** Says that a new version of the app is there. Never during a call. */
export function UpdateCard() {
  const tr = useT();
  const color = useColors();
  const { bottom } = useSafeAreaInsets();
  const { found, show } = useUpdate();
  const calling = useCall((s) => !!s.call);
  if (!found || !show || calling) return null;
  return (
    <View accessibilityLiveRegion="polite" style={{ position: 'absolute', left: 14, right: 14, bottom: bottom + 14, maxWidth: 520, alignSelf: 'center', zIndex: 70, backgroundColor: color.sign, borderRadius: 32, padding: 20, gap: 14, overflow: 'hidden', boxShadow: '0 16px 48px rgba(0,0,0,0.4)' }}>
      <View aria-hidden style={{ position: 'absolute', right: -46, top: -62, width: 172, height: 172, borderRadius: 86, backgroundColor: color.lane }} />
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text size="big" weight={800} tint={color.onSign}>{tr('update.title')}</Text>
          <Text size="small" tint={color.signSoft}>{tr('update.text')}</Text>
        </View>
        <Vehicle kind="van" driving width={138} style={{ marginRight: -14 }} />
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label={tr('update.later')} light style={{ flex: 1, backgroundColor: color.signLine }} onPress={later} />
        <Button kind="lane" icon="download" label={tr('update.go')} style={{ flex: 1 }} onPress={getUpdate} />
      </View>
    </View>
  );
}
