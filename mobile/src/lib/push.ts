import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import { router } from 'expo-router';
import { Platform } from 'react-native';

import { api } from './api';
import { t } from './i18n';

// Push needs a real phone, a development or store build, and an EAS project id.
// Everywhere else the list inside the app still works.
const projectId: string | undefined = Constants.expoConfig?.extra?.eas?.projectId;
const possible =
  Platform.OS !== 'web' &&
  Constants.executionEnvironment !== ExecutionEnvironment.StoreClient &&
  Device.isDevice &&
  !!projectId;

let token: string | null = null;

export async function registerPush() {
  if (!possible) return;
  try {
    const N = await import('expo-notifications');
    N.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false,
      }),
    });
    if (Platform.OS === 'android')
      await N.setNotificationChannelAsync('deliveries', {
        name: t('nav.deliveries'), importance: N.AndroidImportance.HIGH,
      });
    if (!(await N.requestPermissionsAsync()).granted) return;
    token = (await N.getExpoPushTokenAsync({ projectId })).data;
    await api('/api/push-device/', { method: 'POST', body: { token } });
  } catch {
    // tried again at the next start
  }
}

export async function unregisterPush() {
  if (token) await api('/api/push-device/', { method: 'DELETE', body: { token } }).catch(() => undefined);
  token = null;
}

/** Opens the delivery when a notification is tapped, also when that tap started the app. */
export function listenForTaps(onArrive: () => void) {
  if (!possible) return () => undefined;
  let subs: { remove(): void }[] = [];
  let gone = false;
  void import('expo-notifications').then((N) => {
    if (gone) return;
    const go = (r: { notification: { request: { content: { data?: Record<string, unknown> } } } } | null) => {
      const id = r?.notification.request.content.data?.deliveryId;
      if (typeof id === 'number') router.push({ pathname: '/delivery/[id]', params: { id: String(id) } });
    };
    go(N.getLastNotificationResponse());
    N.clearLastNotificationResponse();
    subs = [
      N.addNotificationResponseReceivedListener(go),
      N.addNotificationReceivedListener(onArrive),
    ];
  });
  return () => {
    gone = true;
    subs.forEach((s) => s.remove());
  };
}
