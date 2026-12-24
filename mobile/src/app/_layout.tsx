import '@/lib/tracking'; // registers the background location task before anything renders

import { Mukta_400Regular } from '@expo-google-fonts/mukta/400Regular';
import { Mukta_600SemiBold } from '@expo-google-fonts/mukta/600SemiBold';
import { Mukta_700Bold } from '@expo-google-fonts/mukta/700Bold';
import { Onest_400Regular } from '@expo-google-fonts/onest/400Regular';
import { Onest_600SemiBold } from '@expo-google-fonts/onest/600SemiBold';
import { Onest_700Bold } from '@expo-google-fonts/onest/700Bold';
import { Onest_800ExtraBold } from '@expo-google-fonts/onest/800ExtraBold';
import NetInfo from '@react-native-community/netinfo';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { useFonts } from 'expo-font';
import { SplashScreen, Stack, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CallLayer } from '@/components/CallLayer';
import { LockScreen } from '@/components/LockScreen';
import { Toasts } from '@/components/Toasts';
import { UpdateCard } from '@/components/UpdateCard';
import { IconButton, useFont } from '@/components/ui';
import { loadSession, useSession } from '@/lib/api';
import { answerFrom, declineFrom } from '@/lib/calls';
import { say } from '@/lib/chat';
import { setLang, useT } from '@/lib/i18n';
import { useLive } from '@/lib/live';
import { listenForTaps, registerPush } from '@/lib/push';
import { startWeb } from '@/lib/webPush';
import { forgetTalk } from '@/components/Ask';
import { loadTunes } from '@/lib/sounds';
import { startStay, stopStay } from '@/lib/stay';
import { cache, forgetData, persister } from '@/lib/queries';
import { countWaiting, flush } from '@/lib/sync';
import { resumeDuty, stopUpdates } from '@/lib/tracking';
import { loadMode, useColors } from '@/lib/theme';
import { watchUpdates } from '@/lib/update';

void SplashScreen.preventAutoHideAsync();

/** Inside the data provider, so live updates can reach what is on screen. */
function Live({ signedIn }: { signedIn: boolean }) {
  useLive(signedIn);
  return null;
}

export default function Root() {
  const font = useFont();
  const color = useColors();
  const { ready, user } = useSession();
  const edge = useSafeAreaInsets();
  const [fonts, fontError] = useFonts({
    Mukta400: Mukta_400Regular, Mukta600: Mukta_600SemiBold, Mukta700: Mukta_700Bold,
    Onest400: Onest_400Regular, Onest600: Onest_600SemiBold, Onest700: Onest_700Bold, Onest800: Onest_800ExtraBold,
  });
  const tr = useT();
  const loaded = ready && (fonts || !!fontError);
  const id = user?.id;
  const language = user?.language;

  useEffect(() => {
    void loadMode();
    void loadSession();
  }, []);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    // Holds even when a browser extension or a password manager rewrites the look of an input.
    const look = document.getElementById('chalak-look') ?? document.head.appendChild(Object.assign(document.createElement('style'), { id: 'chalak-look' }));
    look.textContent = `
      [data-field]{box-sizing:border-box!important;flex:1 1 0%!important;width:100%!important;min-width:0!important;align-self:stretch!important;margin:0!important;padding-left:17px!important;border:0!important;border-radius:0!important;outline:0!important;box-shadow:none!important;background-color:transparent!important;color:${color.text}!important}
      [data-field=one]{height:auto!important;min-height:50px!important}[data-field=many]{min-height:90px!important}
      [data-field]:-webkit-autofill,[data-field]:-webkit-autofill:focus{-webkit-text-fill-color:${color.text}!important;box-shadow:0 0 0 200px ${color.card} inset!important;caret-color:${color.text}}`;
  }, [color]);
  useEffect(() => (loaded ? watchUpdates() : undefined), [loaded]);
  useEffect(() => {
    if (loaded) void SplashScreen.hideAsync();
  }, [loaded]);
  useEffect(() => {
    if (language) setLang(language);
  }, [language]);

  useEffect(() => {
    if (!ready) return;
    if (!id) {
      void stopUpdates();
      void stopStay();
      forgetData();
      forgetTalk();
      return;
    }
    void registerPush();
    void loadTunes().then(startWeb);
    void countWaiting();
    void resumeDuty();
    void flush();
    // Send waiting work when the signal returns, when the app opens, and now and then.
    const net = NetInfo.addEventListener((s) => s.isConnected && void flush());
    const app = AppState.addEventListener('change', (s) => s === 'active' && void flush());
    const timer = setInterval(() => void flush(), 30000);
    const taps = listenForTaps(() => {
      for (const key of ['notices', 'mine', 'deliveries', 'delivery']) void cache.invalidateQueries({ queryKey: [key] });
    }, { reply: (chat, text) => void say(chat, text), answer: (call) => void answerFrom(call), decline: (call) => void declineFrom(call) });
    const later = setTimeout(() => void startStay(), 3000); // after the question about notifications
    return () => {
      clearTimeout(later);
      net();
      app.remove();
      clearInterval(timer);
      taps();
    };
  }, [ready, id]);

  if (!loaded) return null;
  const role = user?.role;
  const whole = { backgroundColor: color.page, paddingBottom: 0, paddingLeft: edge.left, paddingRight: edge.right }; // these mind the bottom edge themselves
  return (
    <PersistQueryClientProvider client={cache} persistOptions={{
        persister, maxAge: 7 * 24 * 3600 * 1000, buster: `3-${id ?? ''}`,
        dehydrateOptions: { shouldDehydrateQuery: (q) => q.state.status === 'success' && q.meta?.keep !== false },
      }}>
      <StatusBar style={color.dark ? 'light' : 'dark'} />
      <Live signedIn={!!user} />
      <Stack
        screenOptions={{
          // Opened straight from an address, there is nothing to go back to.
          headerLeft: Platform.OS === 'web' ? (p) => (p.canGoBack ? <IconButton icon="arrow-left" label={tr('common.back')} onPress={() => router.back()} /> : <IconButton icon="home-outline" label={tr('nav.overview')} onPress={() => router.replace('/')} />) : undefined,
          headerTitleStyle: { fontFamily: font(700), fontSize: 19 }, headerStyle: { backgroundColor: color.page }, headerTintColor: color.text,
          headerBackButtonDisplayMode: 'minimal', headerShadowVisible: false,
          // Keeps every screen clear of the phone's own buttons and rounded edges.
          contentStyle: { backgroundColor: color.page, paddingBottom: edge.bottom, paddingLeft: edge.left, paddingRight: edge.right },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="join" options={{ title: 'Chalak' }} />
        <Stack.Protected guard={!user}>
          <Stack.Screen name="login" options={{ headerShown: false, contentStyle: whole }} />
          <Stack.Screen name="forgot" options={{ title: tr('forgot.title') }} />
          <Stack.Screen name="register" options={{ title: tr('register.title') }} />
        </Stack.Protected>
        <Stack.Protected guard={role === 'dispatcher'}>
          <Stack.Screen name="(dispatcher)" options={{ headerShown: false, contentStyle: whole, title: tr('common.back') }} />
          <Stack.Screen name="ask" options={{ headerShown: false, contentStyle: whole }} />
          <Stack.Screen name="invite" options={{ title: tr('invite.title') }} />
          <Stack.Screen name="connect" options={{ title: tr('connect.title') }} />
          <Stack.Screen name="delivery/new" options={{ title: tr('delivery.new') }} />
          <Stack.Screen name="delivery/edit" options={{ title: tr('delivery.edit') }} />
          <Stack.Screen name="delivery/import" options={{ title: tr('import.title') }} />
          <Stack.Screen name="identity-check/[id]" options={{ title: tr('id.review') }} />
          <Stack.Screen name="driver-form" options={{ title: tr('team.editDriver') }} />
          <Stack.Screen name="vehicle-form" options={{ title: tr('team.editVehicle') }} />
        </Stack.Protected>
        <Stack.Protected guard={role === 'driver'}>
          <Stack.Screen name="(driver)" options={{ headerShown: false, contentStyle: whole, title: tr('common.back') }} />
          <Stack.Screen name="identity" options={{ title: tr('id.title') }} />
        </Stack.Protected>
        <Stack.Protected guard={!!user}>
          <Stack.Screen name="delivery/[id]" options={{ title: '' }} />
          <Stack.Screen name="cash" options={{ title: tr('cash.title') }} />
          <Stack.Screen name="cash-book" options={{ title: tr('cash.ledger') }} />
          <Stack.Screen name="person/[id]" options={{ title: '' }} />
          <Stack.Screen name="chat/[id]" options={{ title: tr('nav.messages') }} />
          <Stack.Screen name="trip/[id]" options={{ title: tr('trips.title') }} />
          <Stack.Screen name="notices" options={{ title: tr('nav.notices') }} />
          <Stack.Screen name="settings" options={{ title: tr('nav.settings') }} />
        </Stack.Protected>
      </Stack>
      <CallLayer />
      <UpdateCard />
      <Toasts />
      <LockScreen />
    </PersistQueryClientProvider>
  );
}
