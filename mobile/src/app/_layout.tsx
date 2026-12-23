import '@/lib/tracking'; // registers the background location task before anything renders

import { Mukta_400Regular } from '@expo-google-fonts/mukta/400Regular';
import { Mukta_600SemiBold } from '@expo-google-fonts/mukta/600SemiBold';
import { Mukta_700Bold } from '@expo-google-fonts/mukta/700Bold';
import { Overpass_400Regular } from '@expo-google-fonts/overpass/400Regular';
import { Overpass_600SemiBold } from '@expo-google-fonts/overpass/600SemiBold';
import { Overpass_700Bold } from '@expo-google-fonts/overpass/700Bold';
import { Overpass_800ExtraBold } from '@expo-google-fonts/overpass/800ExtraBold';
import NetInfo from '@react-native-community/netinfo';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { useFonts } from 'expo-font';
import { SplashScreen, Stack, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

import { CallLayer } from '@/components/CallLayer';
import { LockScreen } from '@/components/LockScreen';
import { Toasts } from '@/components/Toasts';
import { IconButton, useFont } from '@/components/ui';
import { loadSession, useSession } from '@/lib/api';
import { setLang, useT } from '@/lib/i18n';
import { useLive } from '@/lib/live';
import { listenForTaps, registerPush } from '@/lib/push';
import { cache, forgetData, persister } from '@/lib/queries';
import { countWaiting, flush } from '@/lib/sync';
import { resumeDuty, stopUpdates } from '@/lib/tracking';
import { loadMode, useColors } from '@/lib/theme';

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
  const [fonts, fontError] = useFonts({
    Mukta400: Mukta_400Regular, Mukta600: Mukta_600SemiBold, Mukta700: Mukta_700Bold,
    Overpass400: Overpass_400Regular, Overpass600: Overpass_600SemiBold, Overpass700: Overpass_700Bold, Overpass800: Overpass_800ExtraBold,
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
    if (loaded) void SplashScreen.hideAsync();
  }, [loaded]);
  useEffect(() => {
    if (language) setLang(language);
  }, [language]);

  useEffect(() => {
    if (!ready) return;
    if (!id) {
      void stopUpdates();
      forgetData();
      return;
    }
    void registerPush();
    void countWaiting();
    void resumeDuty();
    void flush();
    // Send waiting work when the signal returns, when the app opens, and now and then.
    const net = NetInfo.addEventListener((s) => s.isConnected && void flush());
    const app = AppState.addEventListener('change', (s) => s === 'active' && void flush());
    const timer = setInterval(() => void flush(), 30000);
    const taps = listenForTaps(() => {
      for (const key of ['notices', 'mine', 'deliveries', 'delivery']) void cache.invalidateQueries({ queryKey: [key] });
    });
    return () => {
      net();
      app.remove();
      clearInterval(timer);
      taps();
    };
  }, [ready, id]);

  if (!loaded) return null;
  const role = user?.role;
  return (
    <PersistQueryClientProvider client={cache} persistOptions={{
        persister, maxAge: 7 * 24 * 3600 * 1000, buster: `2-${id ?? ''}`,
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
          contentStyle: { backgroundColor: color.page },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Protected guard={!user}>
          <Stack.Screen name="login" options={{ headerShown: false }} />
          <Stack.Screen name="forgot" options={{ title: tr('forgot.title') }} />
          <Stack.Screen name="register" options={{ title: tr('register.title') }} />
        </Stack.Protected>
        <Stack.Protected guard={role === 'dispatcher'}>
          <Stack.Screen name="(dispatcher)" options={{ headerShown: false, title: tr('common.back') }} />
          <Stack.Screen name="delivery/new" options={{ title: tr('delivery.new') }} />
          <Stack.Screen name="delivery/edit" options={{ title: tr('delivery.edit') }} />
          <Stack.Screen name="delivery/import" options={{ title: tr('import.title') }} />
          <Stack.Screen name="chat/[id]" options={{ title: tr('nav.messages') }} />
          <Stack.Screen name="identity-check/[id]" options={{ title: tr('id.review') }} />
          <Stack.Screen name="cash" options={{ title: tr('cash.title') }} />
          <Stack.Screen name="driver-form" options={{ title: tr('team.editDriver') }} />
          <Stack.Screen name="vehicle-form" options={{ title: tr('team.editVehicle') }} />
        </Stack.Protected>
        <Stack.Protected guard={role === 'driver'}>
          <Stack.Screen name="(driver)" options={{ headerShown: false, title: tr('common.back') }} />
          <Stack.Screen name="identity" options={{ title: tr('id.title') }} />
        </Stack.Protected>
        <Stack.Protected guard={!!user}>
          <Stack.Screen name="delivery/[id]" options={{ title: '' }} />
          <Stack.Screen name="trip/[id]" options={{ title: tr('trips.title') }} />
          <Stack.Screen name="notices" options={{ title: tr('nav.notices') }} />
          <Stack.Screen name="settings" options={{ title: tr('nav.settings') }} />
        </Stack.Protected>
      </Stack>
      <Toasts />
      <CallLayer />
      <LockScreen />
    </PersistQueryClientProvider>
  );
}
