import { Platform, View } from 'react-native';

import { useT, type Key } from '@/lib/i18n';
import { rich } from '@/lib/rich';
import { NOTES, RINGS, chooseTune, useTunes, type Tunes as Chosen } from '@/lib/sounds';
import { useColors } from '@/lib/theme';
import { hush } from '@/lib/webPush';
import { Choice, Icon, Text, type IconName } from './ui';

/** The sounds of this device. A tap plays the tune and keeps it. */
export function Tunes() {
  const tr = useT();
  const color = useColors();
  const now = useTunes();
  const choose = <K extends keyof Chosen>(what: K) => (tune: Chosen[K]) => {
    chooseTune(what, tune);
    hush();
    void rich.tune();
  };
  const head = (icon: IconName, label: Key) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: color.press }}><Icon name={icon} size={20} /></View>
      <Text weight={700}>{tr(label)}</Text>
    </View>
  );
  const options = <T extends string>(all: readonly T[]) => all.map((value) => ({ value, label: tr(`tune.${value}` as Key), icon: (value === 'off' ? 'volume-off' : undefined) as IconName | undefined }));
  return (
    <View style={{ backgroundColor: color.card, borderRadius: 26, padding: 18, gap: 14 }}>
      <View style={{ gap: 4 }}>
        <Text size="big" weight={800} accessibilityRole="header">{tr('tune.title')}</Text>
        <Text size="small" tint={color.soft}>{tr(Platform.OS === 'web' ? 'tune.hintWeb' : 'tune.hint')}</Text>
      </View>
      {head('phone-ring-outline', 'tune.call')}
      <Choice inset value={now.call} onChange={choose('call')} options={options(RINGS)} />
      {head('message-text-outline', 'tune.message')}
      <Choice inset value={now.message} onChange={choose('message')} options={options(NOTES)} />
      {head('bell-ring-outline', 'tune.news')}
      <Choice inset value={now.news} onChange={choose('news')} options={options(NOTES)} />
    </View>
  );
}
