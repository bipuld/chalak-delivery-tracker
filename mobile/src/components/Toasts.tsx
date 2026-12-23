import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useT } from '@/lib/i18n';
import { useColors } from '@/lib/theme';
import { dismiss, useToasts } from '@/lib/toasts';
import { useWide } from '@/lib/wide';
import { IconButton, Text } from './ui';

export function Toasts() {
  const tr = useT();
  const color = useColors();
  const wide = useWide();
  const { top } = useSafeAreaInsets();
  const list = useToasts((s) => s.list);
  return (
    <View
      pointerEvents="box-none" accessibilityLiveRegion="assertive"
      style={{ position: 'absolute', top: top + 10, right: 12, left: wide ? undefined : 12, width: wide ? 380 : undefined, gap: 8, zIndex: 50 }}
    >
      {list.map((x) => (
        <View key={x.id} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: color.sign, borderRadius: 16, borderWidth: 2, borderColor: color.onSign, paddingLeft: 16, boxShadow: '0 6px 20px rgba(0,0,0,0.3)' }}>
          <Pressable
            style={{ flex: 1, paddingVertical: 12 }} accessibilityRole="button" disabled={!x.go}
            onPress={() => {
              dismiss(x.id);
              x.go?.();
            }}
          >
            <Text weight={700} tint={color.onSign} numberOfLines={1}>{x.title}</Text>
            {!!x.body && <Text size="small" tint={color.signSoft} numberOfLines={2}>{x.body}</Text>}
          </Pressable>
          <IconButton icon="close" label={tr('chat.close')} tint={color.onSign} onPress={() => dismiss(x.id)} />
        </View>
      ))}
    </View>
  );
}
