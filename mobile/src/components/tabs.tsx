import { router, usePathname } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Tabs } from 'expo-router/js-tabs';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSession } from '@/lib/api';
import { useChats } from '@/lib/chat';
import { useT, type Key } from '@/lib/i18n';
import { useColors } from '@/lib/theme';
import { useWide } from '@/lib/wide';
import { useAI } from '@/lib/queries';
import { Ask, setAskOpen, useAskOpen } from './Ask';
import { HeaderButtons } from './HeaderButtons';
import { NoticeList, setNoticePanel, useNoticePanel } from './Notices';
import { Avatar, Count, Icon, Text, useFont, type IconName } from './ui';
import { Vehicle } from './Vehicle';

interface Tab { name: string; title: Key; icon: IconName; messages?: boolean; home?: boolean }

/** Tabs at the bottom of a phone, a side menu on a computer. */
export function AppTabs({ tabs }: { tabs: Tab[] }) {
  const tr = useT();
  const color = useColors();
  const font = useFont();
  const wide = useWide();
  const waiting = useChats().data?.unread ?? 0;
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
    freezeOnBlur: true, // screens out of sight do no work
    tabBarPosition: wide ? 'left' : 'bottom',
  });
  const asking = useAskOpen() && wide;
  const news = useNoticePanel((s) => s.open) && wide;
  return (
    <View style={{ flex: 1, flexDirection: 'row' }}>
    <View style={{ flex: 1 }}>
    <Tabs screenOptions={options} tabBar={() => (wide ? <SideMenu tabs={tabs} waiting={waiting} /> : <Dock tabs={tabs} waiting={waiting} />)}>
      {tabs.map((tab) => (
        <Tabs.Screen
          key={tab.name} name={tab.name}
          // The home screen greets by itself.
          options={{ title: tr(tab.title), headerShown: !tab.home }}
        />
      ))}
    </Tabs>
    </View>
    {asking && <View style={{ position: 'absolute', right: 14, top: 14, bottom: 14, width: 420, borderRadius: 32, overflow: 'hidden', backgroundColor: color.page, borderWidth: 1, borderColor: color.line, boxShadow: '0 16px 50px rgba(0,0,0,0.28)' }}><Ask onClose={() => setAskOpen(false)} /></View>}
    {news && (
      <>
        <Pressable aria-hidden onPress={() => setNoticePanel(false)} style={{ position: 'absolute', inset: 0 }} />
        <View style={{ position: 'absolute', right: 14, top: 14, bottom: 14, width: 460, borderRadius: 32, overflow: 'hidden', backgroundColor: color.page, borderWidth: 1, borderColor: color.line, boxShadow: '0 16px 50px rgba(0,0,0,0.28)' }}><NoticeList panel /></View>
      </>
    )}
    </View>
  );
}

/** A floating dock: the open tab shows its name, the others their sign. */
function Dock({ tabs, waiting }: { tabs: Tab[]; waiting: number }) {
  const tr = useT();
  const color = useColors();
  const here = usePathname();
  const { bottom } = useSafeAreaInsets();
  return (
    <View style={{ backgroundColor: color.page, paddingHorizontal: 14, paddingTop: 6, paddingBottom: bottom + 10 }}>
      <View accessibilityRole="tablist" style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: color.sign, borderRadius: 34, padding: 7 }}>
        {tabs.map((tab) => {
          const on = here === `/${tab.name}`;
          return (
            <Pressable
              key={tab.name} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={tab.messages && waiting ? `${tr(tab.title)} (${waiting})` : tr(tab.title)}
              onPress={() => {
                if (on) return;
                if (Platform.OS !== 'web') void Haptics.selectionAsync().catch(() => undefined);
                router.navigate(`/${tab.name}` as never);
              }}
              style={({ pressed }) => ({
                flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, height: 52, borderRadius: 26,
                paddingHorizontal: on ? 14 : 0, flex: on ? undefined : 1, backgroundColor: on ? color.lane : undefined, transform: [{ scale: pressed ? 0.93 : 1 }],
              })}
            >
              <View>
                <Icon name={tab.icon} size={24} tint={on ? color.onLane : color.signSoft} />
                {tab.messages && !on && <Count n={waiting} style={{ position: 'absolute', top: -9, left: 13 }} />}
              </View>
              {on && <Text size="small" weight={700} tint={color.onLane} numberOfLines={1}>{tr(tab.title)}</Text>}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function SideMenu({ tabs, waiting }: { tabs: Tab[]; waiting: number }) {
  const tr = useT();
  const color = useColors();
  const here = usePathname();
  const user = useSession((s) => s.user);
  const smart = useAI(user?.role === 'dispatcher').data?.ask;
  const row = (key: string, icon: IconName, label: string, on: boolean, go: () => void, extra?: ReactNode) => (
    <Pressable
      key={key} role="link" aria-current={on ? 'page' : undefined} onPress={go}
      style={(s) => ({
        flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 50, paddingHorizontal: 14, borderRadius: 18,
        backgroundColor: on ? color.lane : (s as { hovered?: boolean }).hovered ? color.signLine : undefined,
      })}
    >
      <Icon name={icon} size={23} tint={on ? color.onLane : color.signSoft} />
      <Text weight={on ? 700 : 600} tint={on ? color.onLane : color.onSign} style={{ flex: 1 }}>{label}</Text>
      {extra}
    </Pressable>
  );
  return (
    <View role="navigation" style={{ width: 246, padding: 14, paddingRight: 0, backgroundColor: color.page }}>
      <View style={{ flex: 1, backgroundColor: color.sign, borderRadius: 32, padding: 14, gap: 4, overflow: 'hidden' }}>
        <View style={{ paddingHorizontal: 10, paddingTop: 10, paddingBottom: 20, flexDirection: 'row', alignItems: 'center' }}>
          <Text weight={800} tint={color.onSign} style={{ fontSize: 27, lineHeight: 36, letterSpacing: -0.8 }}>Chalak</Text>
          <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: color.lane, marginLeft: 4, marginTop: 13 }} />
        </View>
        {tabs.map((tab) => row(tab.name, tab.icon, tr(tab.title), here === `/${tab.name}`, () => router.navigate(`/${tab.name}` as never), tab.messages && <Count n={waiting} />))}
        {smart && row('ask', 'creation', tr('ask.title'), false, () => setAskOpen(true))}
        <View style={{ flex: 1 }} />
        <View aria-hidden style={{ alignItems: 'center', marginBottom: 4 }}>
          <Vehicle kind="van" width={170} />
        </View>
        <Pressable role="link" onPress={() => router.push('/settings')} style={(s) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 20, backgroundColor: (s as { hovered?: boolean }).hovered ? '#FFFFFF24' : '#FFFFFF14' })}>
          <Avatar id={user?.id} name={user?.name ?? '?'} size={38} />
          <View style={{ flex: 1 }}>
            <Text size="small" weight={700} tint={color.onSign} numberOfLines={1}>{user?.name}</Text>
            <Text size="small" tint={color.signSoft} numberOfLines={1}>{user?.company_name}</Text>
          </View>
          <Icon name="cog-outline" size={20} tint={color.signSoft} />
        </Pressable>
      </View>
    </View>
  );
}
