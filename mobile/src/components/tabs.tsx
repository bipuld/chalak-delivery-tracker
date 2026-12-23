import { router } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import type { ComponentProps } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useT, type Key } from '@/lib/i18n';
import { useWide } from '@/lib/wide';
import { useUnread } from '@/lib/queries';
import { Icon, IconButton, color, type IconName } from './ui';

export function HeaderButtons() {
  const tr = useT();
  const unread = useUnread().data?.count ?? 0;
  return (
    <View style={{ flexDirection: 'row', marginRight: 8 }}>
      <IconButton icon="bell-outline" label={tr('nav.notices')} badge={unread} onPress={() => router.push('/notices')} />
      <IconButton icon="cog-outline" label={tr('nav.settings')} onPress={() => router.push('/settings')} />
    </View>
  );
}

export function AppTabs({ tabs }: { tabs: { name: string; title: Key; icon: IconName }[] }) {
  const tr = useT();
  const { bottom } = useSafeAreaInsets();
  const wide = useWide();
  const options: ComponentProps<typeof Tabs>['screenOptions'] = {
    headerRight: () => <HeaderButtons />,
    headerTitleAlign: 'left',
    headerTitleStyle: { fontFamily: 'Mukta700', fontSize: 24, color: color.ink },
    headerShadowVisible: false,
    sceneStyle: { backgroundColor: color.paper },
    tabBarActiveTintColor: color.ink,
    tabBarInactiveTintColor: color.soft,
    tabBarLabelStyle: { fontFamily: 'Mukta600', fontSize: 12, lineHeight: 18 },
    ...(wide
      ? {
          tabBarPosition: 'left' as const, tabBarVariant: 'material' as const, tabBarLabelPosition: 'beside-icon' as const,
          tabBarStyle: { width: 236, backgroundColor: color.ink, paddingTop: 20, borderRightWidth: 0 },
          tabBarLabelStyle: { fontFamily: 'Mukta600', fontSize: 16, lineHeight: 24 },
          tabBarActiveTintColor: color.ink, tabBarInactiveTintColor: '#C9D0D5', tabBarActiveBackgroundColor: color.gold,
          tabBarItemStyle: { marginVertical: 2 },
        }
      : { tabBarStyle: { height: 60 + bottom, paddingTop: 4 } }),
  };
  return (
    <Tabs screenOptions={options}>
      {tabs.map((tab) => (
        <Tabs.Screen
          key={tab.name} name={tab.name}
          options={{ title: tr(tab.title), tabBarIcon: ({ color: tint }) => <Icon name={tab.icon} size={25} tint={String(tint)} /> }}
        />
      ))}
    </Tabs>
  );
}
