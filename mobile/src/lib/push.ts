import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import { router } from 'expo-router';
import { AppState, Linking, Platform } from 'react-native';

import { api, currentUser } from './api';
import { t } from './i18n';
import { inbox } from './link';
import { hrefOf } from './notices';
import { rich } from './rich';
import { loadTunes, useTunes } from './sounds';

// Two ways to a notification. While Android keeps the app alive in the background, the live link
// brings the news and the app shows it itself. When the app is closed, the push service does, which needs
// a store or development build and an EAS project id.
const native = Platform.OS !== 'web';
const projectId: string | undefined = Constants.expoConfig?.extra?.eas?.projectId;
const possible = native && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient && Device.isDevice && !!projectId;

let token: string | null = null;
let ready = false;
const load = () => import('expo-notifications');

export async function registerPush() {
  if (!native) return;
  try {
    const N = await load();
    N.setNotificationHandler({
      handleNotification: async () => {
        // While the app is open it shows its own card, which also knows what is on screen.
        const away = AppState.currentState !== 'active';
        return { shouldShowBanner: away, shouldShowList: away, shouldPlaySound: away, shouldSetBadge: false };
      },
    });
    if (Platform.OS === 'android') {
      const { HIGH, MAX } = N.AndroidImportance;
      await N.setNotificationChannelAsync('deliveries', { name: t('nav.deliveries'), importance: HIGH, vibrationPattern: [0, 260] });
      await N.setNotificationChannelAsync('messages', { name: t('nav.messages'), importance: HIGH, vibrationPattern: [0, 120, 90, 160] });
      await N.setNotificationChannelAsync('calls', {
        name: t('call.recent'), importance: MAX, vibrationPattern: [0, 700, 500, 700, 500, 700, 500, 700], lockscreenVisibility: N.AndroidNotificationVisibility.PUBLIC,
      });
    }
    await N.setNotificationCategoryAsync('message', [
      { identifier: 'reply', buttonTitle: t('chat.reply'), textInput: { submitButtonTitle: t('chat.send'), placeholder: t('chat.write') }, options: { opensAppToForeground: false } },
    ]);
    await N.setNotificationCategoryAsync('call', [
      { identifier: 'answer', buttonTitle: t('call.answer'), options: { opensAppToForeground: true } },
      { identifier: 'decline', buttonTitle: t('call.decline'), options: { opensAppToForeground: false, isDestructive: true } },
    ]);
    if (!(await N.requestPermissionsAsync()).granted) return;
    ready = true;
    if (!possible) return;
    token = (await N.getExpoPushTokenAsync({ projectId })).data;
    await api('/api/push-device/', { method: 'POST', body: { token, ...(await tunesOfPhone()) } });
  } catch {
    // tried again at the next start
  }
}

/**
 * The channels and sounds this phone plays, so that a notification that arrives while Chalak is closed
 * rings and vibrates the same way as one shown by the app.
 */
async function tunesOfPhone() {
  await loadTunes();
  const { call, message, news } = useTunes.getState();
  const file = (tune: string) => (tune === 'off' ? null : `${tune}.wav`);
  return { channels: rich.names(), sounds: { call: file(call), message: file(message), news: file(news) } };
}

/** After a tune or vibration was changed. */
export async function sendTunes() {
  if (token) await api('/api/push-device/', { method: 'POST', body: { token, ...(await tunesOfPhone()) } }).catch(() => undefined);
}

export async function unregisterPush() {
  if (token) await api('/api/push-device/', { method: 'DELETE', body: { token } }).catch(() => undefined);
  token = null;
}

/** `photo` is the full address of the sender's picture; `sender` and `team` are for the conversation of everyone. */
export interface PhoneNotice { title: string; body: string; photo?: string; sender?: string; team?: boolean; kind?: string; data: { chat?: string; call?: string; deliveryId?: number; screen?: string; update?: string; kind?: string; person?: number } }
/** A notification from the app itself, while it waits in the background. The push service shows its own. */
export function showOnPhone(notice: PhoneNotice) {
  // The push service knows nothing of new versions, so those are always shown from here.
  if (!ready || (token && !notice.data.update) || rich.show(notice)) return;
  const { title, body, data } = notice;
  const tune = useTunes.getState()[data.call ? 'call' : data.chat ? 'message' : 'news'];
  const kind = data.call ? 'call' : data.chat ? 'message' : undefined;
  void load().then((N) =>
    N.scheduleNotificationAsync({
      identifier: data.call ? `call-${data.call}` : undefined,
      content: {
        title, body, data, sound: Platform.OS === 'android' ? 'default' : tune === 'off' ? false : `${tune}.wav`, priority: N.AndroidNotificationPriority.MAX, color: '#FF6A1F',
        ...(kind && { categoryIdentifier: kind }), ...(data.call && { sticky: true, autoDismiss: true }),
      },
      trigger: Platform.OS === 'android' ? { channelId: data.call ? 'calls' : data.chat ? 'messages' : 'deliveries' } : null,
    }),
  ).catch(() => undefined);
}
export function hideCallNotice(id: string) {
  rich.hide(`call-${id}`);
  if (ready) void load().then((N) => N.dismissNotificationAsync(`call-${id}`)).catch(() => undefined);
}

export interface Answers { reply: (chat: string, text: string) => void; answer: (call: string) => void; decline: (call: string) => void }

function openNotice({ call, deliveryId, chat, update, kind, person }: PhoneNotice['data']) {
  const href = kind ? hrefOf({ kind, delivery: deliveryId, person }, currentUser()?.role === 'dispatcher') : undefined;
  if (update?.startsWith('https://')) void Linking.openURL(update).catch(() => undefined);
  else if (call) router.push(inbox());
  else if (href) router.push(href);
  else if (deliveryId) router.push({ pathname: '/delivery/[id]', params: { id: String(deliveryId) } });
  else if (chat) router.push({ pathname: '/chat/[id]', params: { id: chat } });
  else router.push('/notices');
}

/** What a tap or a button on a notification does, also when that tap started the app. */
export function listenForTaps(onArrive: () => void, act: Answers) {
  if (!native) return () => undefined;
  void rich.prepare(act, openNotice);
  let subs: { remove(): void }[] = [];
  let gone = false;
  void load().then((N) => {
    if (gone) return;
    type Response = NonNullable<ReturnType<typeof N.getLastNotificationResponse>>;
    const go = (r: Response | null) => {
      const data = r?.notification.request.content.data;
      if (!r || !data) return;
      const { chat, call, deliveryId } = data;
      if (r.actionIdentifier === 'reply' && typeof chat === 'string') {
        if (r.userText?.trim()) act.reply(chat, r.userText.trim());
        void N.dismissNotificationAsync(r.notification.request.identifier);
      } else if (typeof call === 'string') {
        if (r.actionIdentifier === 'decline') act.decline(call);
        else if (r.actionIdentifier === 'answer') act.answer(call);
        else router.push(inbox());
      } else openNotice({ deliveryId: typeof deliveryId === 'number' ? deliveryId : undefined, chat: typeof chat === 'string' ? chat : undefined, update: typeof data.update === 'string' ? data.update : undefined, kind: typeof data.kind === 'string' ? data.kind : undefined, person: typeof data.person === 'number' ? data.person : undefined });
    };
    go(N.getLastNotificationResponse());
    N.clearLastNotificationResponse();
    subs = [N.addNotificationResponseReceivedListener(go), N.addNotificationReceivedListener(onArrive)];
  }).catch(() => undefined);
  return () => {
    gone = true;
    subs.forEach((s) => s.remove());
  };
}
