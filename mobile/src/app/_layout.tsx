import '@/lib/tracking'; // registers the background location task before anything renders

import { Mukta_400Regular } from '@expo-google-fonts/mukta/400Regular';
import { Mukta_600SemiBold } from '@expo-google-fonts/mukta/600SemiBold';
import { Mukta_700Bold } from '@expo-google-fonts/mukta/700Bold';
import NetInfo from '@react-native-community/netinfo';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { useFonts } from 'expo-font';
import { SplashScreen, Stack, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { LockScreen } from '@/components/LockScreen';
import { IconButton, color } from '@/components/ui';
import { loadSession, useSession } from '@/lib/api';
import { setLang, useT } from '@/lib/i18n';
import { listenForTaps, registerPush } from '@/lib/push';
import { cache, forgetData, persister } from '@/lib/queries';
import { countWaiting, flush } from '@/lib/sync';
import { resumeDuty, stopUpdates } from '@/lib/tracking';

void SplashScreen.preventAutoHideAsync();

export default function Root() {
  const { ready, user } = useSession();
  const [fonts, fontError] = useFonts({
    Mukta400: Mukta_400Regular, Mukta600: Mukta_600SemiBold, Mukta700: Mukta_700Bold,
  });
  const tr = useT();
  const loaded = ready && (fonts || !!fontError);
  const id = user?.id;
  const language = user?.language;

  useEffect(() => void loadSession(), []);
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
      <StatusBar style="dark" />
      <Stack
        screenOptions={({ navigation }) => ({
          // Opened straight from an address, there is nothing to go back to.
          ...(navigation.canGoBack() ? {} : { headerLeft: () => <IconButton icon="home-outline" label={tr('nav.overview')} onPress={() => router.replace('/')} /> }),
          headerTitleStyle: { fontFamily: 'Mukta600', fontSize: 19 }, headerTintColor: color.ink,
          headerBackButtonDisplayMode: 'minimal', headerShadowVisible: false,
          contentStyle: { backgroundColor: color.paper },
        })}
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
          <Stack.Screen name="cash" options={{ title: tr('cash.title') }} />
          <Stack.Screen name="driver-form" options={{ title: tr('team.editDriver') }} />
          <Stack.Screen name="vehicle-form" options={{ title: tr('team.editVehicle') }} />
        </Stack.Protected>
        <Stack.Protected guard={role === 'driver'}>
          <Stack.Screen name="(driver)" options={{ headerShown: false, title: tr('common.back') }} />
        </Stack.Protected>
        <Stack.Protected guard={!!user}>
          <Stack.Screen name="delivery/[id]" options={{ title: '' }} />
          <Stack.Screen name="trip/[id]" options={{ title: tr('trips.title') }} />
          <Stack.Screen name="notices" options={{ title: tr('nav.notices') }} />
          <Stack.Screen name="settings" options={{ title: tr('nav.settings') }} />
        </Stack.Protected>
      </Stack>
      <LockScreen />
    </PersistQueryClientProvider>
  );
}
