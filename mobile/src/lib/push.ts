import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import { router } from 'expo-router';
import { Platform } from 'react-native';

import { api } from './api';
import { t } from './i18n';
import { inbox } from './link';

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
        // While the app is open it shows its own card, which also knows what is on screen.
        shouldShowBanner: false, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false,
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
      const data = r?.notification.request.content.data;
      if (typeof data?.deliveryId === 'number') router.push({ pathname: '/delivery/[id]', params: { id: String(data.deliveryId) } });
      else if (typeof data?.chat === 'string') router.push({ pathname: '/chat/[id]', params: { id: data.chat } });
      else if (data?.call) router.push(inbox());
      else if (data) router.push('/notices');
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
