import { router } from 'expo-router';
import { View } from 'react-native';

import { useT } from '@/lib/i18n';
import { useUnread } from '@/lib/queries';
import { setMode, useColors, useMode } from '@/lib/theme';
import { useWide } from '@/lib/wide';
import { setNoticePanel, useNoticePanel } from './Notices';
import { IconButton } from './ui';

export function HeaderButtons({ tint }: { tint?: string }) {
  const tr = useT();
  const color = useColors();
  const mode = useMode((s) => s.mode);
  const wide = useWide();
  const open = useNoticePanel((s) => s.open);
  const unread = useUnread().data?.count ?? 0;
  return (
    <View style={{ flexDirection: 'row', marginRight: 10 }}>
      <IconButton
        tint={tint} icon={color.dark ? 'weather-sunny' : 'weather-night'} label={tr(color.dark ? 'theme.light' : 'theme.dark')}
        onPress={() => setMode(color.dark ? 'light' : 'dark')} key={mode}
      />
      <IconButton tint={tint} icon="bell-outline" label={tr('nav.notices')} badge={unread} onPress={() => (wide ? setNoticePanel(!open) : router.push('/notices'))} />
      <IconButton tint={tint} icon="cog-outline" label={tr('nav.settings')} onPress={() => router.push('/settings')} />
    </View>
  );
}
