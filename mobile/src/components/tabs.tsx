import { router, usePathname } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { useState, type ComponentProps } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSession } from '@/lib/api';
import { useThreads } from '@/lib/chat';
import { digits, useT, type Key } from '@/lib/i18n';
import { useUnread } from '@/lib/queries';
import { useColors, useMode, setMode } from '@/lib/theme';
import { useWide } from '@/lib/wide';
import { Avatar, Count, Icon, IconButton, Text, useFont, type IconName } from './ui';

interface Tab { name: string; title: Key; icon: IconName; messages?: boolean }

export function HeaderButtons() {
  const tr = useT();
  const color = useColors();
  const mode = useMode((s) => s.mode);
  const unread = useUnread().data?.count ?? 0;
  return (
    <View style={{ flexDirection: 'row', marginRight: 10 }}>
      <IconButton
        icon={color.dark ? 'weather-sunny' : 'weather-night'} label={tr(color.dark ? 'theme.light' : 'theme.dark')}
        onPress={() => setMode(color.dark ? 'light' : 'dark')} key={mode}
      />
      <IconButton icon="bell-outline" label={tr('nav.notices')} badge={unread} onPress={() => router.push('/notices')} />
      <IconButton icon="cog-outline" label={tr('nav.settings')} onPress={() => router.push('/settings')} />
    </View>
  );
}

/** Tabs at the bottom of a phone, a road-sign green side menu on a computer. */
export function AppTabs({ tabs }: { tabs: Tab[] }) {
  const tr = useT();
  const color = useColors();
  const font = useFont();
  const wide = useWide();
  const { bottom } = useSafeAreaInsets();
  const waiting = useThreads().data?.unread ?? 0;
  // The tab on screen; it stays the same while another screen lies on top.
  const here = usePathname().slice(1);
  const [shown, setShown] = useState(here);
  if (here !== shown && tabs.some((x) => x.name === here)) setShown(here);
  const options: ComponentProps<typeof Tabs>['screenOptions'] = ({ route }) => ({
    headerRight: () => <HeaderButtons />,
    headerTitleAlign: 'left',
    headerStyle: { backgroundColor: color.page },
    headerTintColor: color.text,
    headerTitleStyle: { fontFamily: font(800), fontSize: 25, color: color.text },
    headerShadowVisible: false,
    // A browser would still let the keyboard reach the tabs underneath. Hidden, not removed, so maps keep their size.
    sceneStyle: [{ backgroundColor: color.page }, Platform.OS === 'web' && route.name !== shown && ({ visibility: 'hidden' } as object)],
    tabBarActiveTintColor: color.main,
    tabBarInactiveTintColor: color.soft,
    tabBarLabelStyle: { fontFamily: font(600), fontSize: 11.5, lineHeight: 17 },
    tabBarPosition: wide ? 'left' : 'bottom',
    tabBarStyle: { height: 62 + bottom, paddingTop: 5, backgroundColor: color.card, borderTopColor: color.line },
  });
  return (
    <Tabs screenOptions={options} tabBar={wide ? () => <SideMenu tabs={tabs} waiting={waiting} /> : undefined}>
      {tabs.map((tab) => (
        <Tabs.Screen
          key={tab.name} name={tab.name}
          options={{
            title: tr(tab.title),
            tabBarBadge: tab.messages && waiting ? digits(String(waiting)) : undefined,
            tabBarBadgeStyle: { backgroundColor: '#D5312B', color: '#FFFFFF', fontFamily: font(700), fontSize: 11 },
            tabBarIcon: ({ color: tint }) => <Icon name={tab.icon} size={25} tint={String(tint)} />,
          }}
        />
      ))}
    </Tabs>
  );
}

function SideMenu({ tabs, waiting }: { tabs: Tab[]; waiting: number }) {
  const tr = useT();
  const color = useColors();
  const here = usePathname();
  const user = useSession((s) => s.user);
  return (
    <View role="navigation" style={{ width: 232, backgroundColor: color.sign, padding: 14, gap: 4 }}>
      <View style={{ paddingHorizontal: 10, paddingTop: 8, paddingBottom: 22 }}>
        <Text weight={800} tint={color.onSign} style={{ fontSize: 28, lineHeight: 38 }}>Chalak</Text>
        <View style={{ height: 4, width: 44, borderRadius: 2, backgroundColor: color.lane }} />
      </View>
      {tabs.map((tab) => {
        const on = here === `/${tab.name}`;
        return (
          <Pressable
            key={tab.name} role="link" aria-current={on ? 'page' : undefined} onPress={() => router.navigate(`/${tab.name}` as never)}
            style={(s) => ({
              flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 48, paddingHorizontal: 14, borderRadius: 14,
              backgroundColor: on ? color.onSign : (s as { hovered?: boolean }).hovered ? color.signLine : undefined,
            })}
          >
            <Icon name={tab.icon} size={23} tint={on ? '#00573E' : color.onSign} />
            <Text weight={700} tint={on ? '#00573E' : color.onSign} style={{ flex: 1 }}>{tr(tab.title)}</Text>
            {tab.messages && <Count n={waiting} />}
          </Pressable>
        );
      })}
      <View style={{ flex: 1 }} />
      <Pressable role="link" onPress={() => router.push('/settings')} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderTopWidth: 1, borderColor: color.signLine }}>
        <Avatar name={user?.name ?? '?'} size={38} />
        <View style={{ flex: 1 }}>
          <Text size="small" weight={700} tint={color.onSign} numberOfLines={1}>{user?.name}</Text>
          <Text size="small" tint={color.signSoft} numberOfLines={1}>{user?.company_name}</Text>
        </View>
      </Pressable>
    </View>
  );
}
