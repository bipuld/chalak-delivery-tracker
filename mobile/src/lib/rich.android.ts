import type * as Kit from 'react-native-notify-kit';

import { currentUser } from './api';
import { API_URL } from './config';
import { t } from './i18n';
import { GROUPS, groupOf, lookOf } from './notices';
import type { Answers, PhoneNotice } from './push';

// Android notifications like those of a messenger: a conversation with photos and an answer field, and a
// call that keeps ringing with Answer and Decline. Expo Go does not contain the library; then, or if
// anything goes wrong here, push.ts shows the simple kind.
const kit: typeof Kit | null = (() => {
  try {
    return require('react-native-notify-kit') as typeof Kit;
  } catch {
    return null;
  }
})();
const ORANGE = '#FF6A1F';
const RING_MS = 45000;
const STAY = 'stay-reachable';
let ready = false;
let answers: Answers | null = null;
let open: (data: PhoneNotice['data']) => void = () => undefined;
/** The last lines of each conversation, so that several messages share one notification. */
const talks = new Map<string, Kit.AndroidMessagingStyleMessage[]>();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function onEvent({ type, detail }: Kit.Event) {
  if (!kit) return;
  const data = (detail.notification?.data ?? {}) as { chat?: string; call?: string; deliveryId?: string; screen?: string; kind?: string; person?: string };
  const id = detail.notification?.id;
  if (type === kit.EventType.DISMISSED && data.chat) talks.delete(data.chat);
  if (type === kit.EventType.ACTION_PRESS) {
    const press = detail.pressAction?.id;
    if (press === 'reply' && data.chat) {
      if (detail.input?.trim()) answers?.reply(data.chat, detail.input.trim());
      talks.delete(data.chat);
      if (id) void kit.default.cancelNotification(id);
    }
    if (press === 'write' && data.person) open({ chat: `office-${data.person}` });
    if (press === 'answer' && data.call) answers?.answer(data.call);
    if (press === 'decline' && data.call) answers?.decline(data.call);
  }
  // The first button does what a tap does.
  if ((type === kit.EventType.PRESS || (type === kit.EventType.ACTION_PRESS && detail.pressAction?.id === 'default')) && id !== STAY) {
    if (data.chat) talks.delete(data.chat);
    open({ ...data, deliveryId: data.deliveryId ? Number(data.deliveryId) : undefined, person: data.person ? Number(data.person) : undefined });
  }
}

if (kit)
  try {
    kit.default.onBackgroundEvent(async (e) => onEvent(e));
  } catch {
    // the simple notifications go on
  }

async function display({ title, body, data, photo, sender, team, kind }: PhoneNotice) {
  if (!kit) return;
  const { AndroidStyle, AndroidImportance, AndroidCategory, AndroidVisibility } = kit;
  const icon = photo || undefined;
  const plain = Object.fromEntries(Object.entries(data).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)]));
  const base = { smallIcon: 'notification_icon', color: ORANGE, importance: AndroidImportance.HIGH, pressAction: { id: 'default', launchActivity: 'default' }, ...(icon && { largeIcon: icon, circularLargeIcon: true }) };
  if (data.call)
    return void (await kit.default.displayNotification({
      id: `call-${data.call}`, title: `<b>${escape(title)}</b>`, body, data: plain,
      android: {
        ...base, channelId: 'ringing', category: AndroidCategory.CALL, visibility: AndroidVisibility.PUBLIC, ongoing: true, autoCancel: false, loopSound: true, timeoutAfter: RING_MS,
        fullScreenAction: { id: 'default', launchActivity: 'default' }, lightUpScreen: true,
        actions: [
          { title: `<font color="#D5312B"><b>${escape(t('call.decline'))}</b></font>`, pressAction: { id: 'decline' } },
          { title: `<font color="#1FA85C"><b>${escape(t('call.answer'))}</b></font>`, pressAction: { id: 'answer', launchActivity: 'default' } },
        ],
      },
    }));
  if (data.chat) {
    const who = { name: sender ?? title, ...(icon && { icon }) };
    const lines = [...(talks.get(data.chat) ?? []), { text: body, timestamp: Date.now(), person: who }].slice(-6);
    talks.set(data.chat, lines);
    return void (await kit.default.displayNotification({
      id: `chat-${data.chat}`, title, body, data: plain,
      android: {
        ...base, channelId: 'talk', category: AndroidCategory.MESSAGE, showTimestamp: true, timestamp: Date.now(),
        style: { type: AndroidStyle.MESSAGING, person: { name: 'Chalak' }, messages: lines, ...(team && { title, group: true }) },
        actions: [{ title: t('chat.reply'), pressAction: { id: 'reply' }, input: { allowFreeFormInput: true, placeholder: t('chat.write') } }],
      },
    }));
  }
  // The person's photo, or a round sign in the colour of the news. The group stands beside the app's name.
  const look = lookOf(data.update ? 'update' : kind);
  const group = GROUPS.find((g) => g.id === groupOf(kind));
  const act = look.action ?? 'notice.open';
  await kit.default.displayNotification({
    ...(data.update && { id: 'new-version' }), title: `<b>${escape(title)}</b>`, body, data: plain, ...(group && { subtitle: t(group.label) }),
    android: {
      ...base, color: look.mark, channelId: look.urgent ? 'urgent' : 'news', showTimestamp: true, timestamp: Date.now(), largeIcon: icon ?? `${API_URL}/static/core/notice/${look.sign}.png`, circularLargeIcon: true,
      style: { type: AndroidStyle.BIGTEXT, text: body },
      actions: data.update ? undefined : [
        { title: `<b>${escape(t(act))}</b>`, pressAction: { id: 'default', launchActivity: 'default' } },
        ...(data.person && currentUser()?.role === 'dispatcher' ? [{ title: escape(t('person.write')), pressAction: { id: 'write', launchActivity: 'default' } }] : []),
      ],
    },
  });
}
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const rich = {
  possible: !!kit,
  /** Once after signing in. True when this phone can show the rich kind. */
  async prepare(act: Answers, go: typeof open) {
    if (!kit) return false;
    answers = act;
    open = go;
    try {
      const { AndroidImportance, AndroidVisibility } = kit;
      const n = kit.default;
      await n.createChannel({ id: 'ringing', name: t('call.recent'), importance: AndroidImportance.HIGH, sound: 'ring', vibration: true, vibrationPattern: [300, 700, 500, 700], visibility: AndroidVisibility.PUBLIC });
      await n.createChannel({ id: 'talk', name: t('nav.messages'), importance: AndroidImportance.HIGH, sound: 'notice', vibration: true });
      await n.createChannel({ id: 'news', name: t('nav.deliveries'), importance: AndroidImportance.HIGH, sound: 'notice', vibration: true });
      await n.createChannel({ id: 'urgent', name: t('group.alert'), importance: AndroidImportance.HIGH, sound: 'notice', vibration: true, vibrationPattern: [200, 250, 150, 250] });
      await n.createChannel({ id: 'stay', name: t('stay.title'), importance: AndroidImportance.MIN });
      n.onForegroundEvent(onEvent);
      const first = await n.getInitialNotification();
      if (first) onEvent({ type: first.pressAction.id === 'default' ? kit.EventType.PRESS : kit.EventType.ACTION_PRESS, detail: { notification: first.notification, pressAction: first.pressAction, input: first.input } } as Kit.Event);
      ready = true;
    } catch {
      ready = false;
    }
    return ready;
  },
  /** False when the simple kind has to do it. */
  show(n: PhoneNotice) {
    if (!ready) return false;
    void display(n).catch(() => undefined);
    return true;
  },
  hide(id: string) {
    if (ready && kit) void kit.default.cancelNotification(id).catch(() => undefined);
  },
  /**
   * Keeps the app reachable in the background, so calls ring and messages arrive while there is a network.
   * Android asks for a small lasting notification in return. `link` connects when no screen of the app does.
   */
  async stay(on: boolean, link: () => () => void) {
    if (!kit || !ready) return;
    try {
      const n = kit.default;
      stop();
      if (!on) return void (await n.stopForegroundService());
      let going = true;
      n.registerForegroundService(async () => {
        const close = link();
        while (going) await wait(5000);
        close();
      });
      stop = () => { going = false; };
      await n.displayNotification({
        id: STAY, title: t('stay.on'), body: t('stay.body'),
        android: { channelId: 'stay', smallIcon: 'notification_icon', color: ORANGE, asForegroundService: true, foregroundServiceTypes: [kit.AndroidForegroundServiceType.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING], ongoing: true, showTimestamp: false, pressAction: { id: 'default', launchActivity: 'default' } },
      });
    } catch {
      stop();
    }
  },
};
let stop = () => {};
