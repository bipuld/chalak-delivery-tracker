import type * as Kit from 'react-native-notify-kit';

import { currentUser } from './api';
import { API_URL } from './config';
import { t } from './i18n';
import { GROUPS, groupOf, lookOf } from './notices';
import type { Answers, PhoneNotice } from './push';
import { buzzes, loadTunes, useTunes } from './sounds';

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
        ...base, channelId: channel('ringing'), category: AndroidCategory.CALL, visibility: AndroidVisibility.PUBLIC, ongoing: true, autoCancel: false, loopSound: true, timeoutAfter: RING_MS,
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
    const row = Date.now() - (lines.at(-2)?.timestamp ?? 0) < 4000; // ten photos in a row ring once
    talks.set(data.chat, lines);
    return void (await kit.default.displayNotification({
      id: `chat-${data.chat}`, title, body, data: plain,
      android: {
        ...base, channelId: channel('talk'), category: AndroidCategory.MESSAGE, onlyAlertOnce: row, showTimestamp: true, timestamp: Date.now(),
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
      ...base, color: look.mark, channelId: channel(look.urgent ? 'urgent' : 'news'), showTimestamp: true, timestamp: Date.now(), largeIcon: icon ?? `${API_URL}/static/core/notice/${look.sign}.png`, circularLargeIcon: true,
      style: { type: AndroidStyle.BIGTEXT, text: body },
      actions: data.update ? undefined : [
        { title: `<b>${escape(t(act))}</b>`, pressAction: { id: 'default', launchActivity: 'default' } },
        ...(data.person && currentUser()?.role === 'dispatcher' ? [{ title: escape(t('person.write')), pressAction: { id: 'write', launchActivity: 'default' } }] : []),
      ],
    },
  });
}
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Android fixes the sound and the vibration of a channel for ever, so each choice has channels of its own.
 */
const tuneOf = (id: Channel) => useTunes.getState()[kindOf(id)];
const kindOf = (id: Channel) => (id === 'ringing' ? 'call' : id === 'talk' ? 'message' : 'news');
const channel = (id: Channel) => `${id}${['ring', 'notice'].includes(tuneOf(id)) ? '' : `-${tuneOf(id)}`}${buzzes(kindOf(id)) ? '-buzz' : '-still'}`;
type Channel = 'ringing' | 'talk' | 'news' | 'urgent';

async function channels() {
  if (!kit) return;
  const n = kit.default;
  const all: { id: Channel; name: string; vibrationPattern: number[] }[] = [
    { id: 'ringing', name: t('call.recent'), vibrationPattern: [300, 700, 500, 700] },
    { id: 'talk', name: t('nav.messages'), vibrationPattern: [10, 120, 90, 160] },
    { id: 'news', name: t('nav.deliveries'), vibrationPattern: [10, 260] },
    { id: 'urgent', name: t('group.alert'), vibrationPattern: [200, 250, 150, 250] },
  ];
  for (const { id, name, vibrationPattern } of all) {
    const shake = buzzes(kindOf(id));
    const tune = tuneOf(id);
    await n.createChannel({
      name, id: channel(id), importance: kit.AndroidImportance.HIGH, vibration: shake, ...(shake && { vibrationPattern }), ...(tune !== 'off' && { sound: tune }), ...(id === 'ringing' && { visibility: kit.AndroidVisibility.PUBLIC }),
    });
  }
  // Those of the tunes before would only fill the list in Android's settings.
  const mine = all.map((c) => channel(c.id));
  for (const c of await n.getChannels()) if (/^(ringing|talk|news|urgent)(-|$)/.test(c.id) && !mine.includes(c.id)) await n.deleteChannel(c.id);
}

export const rich = {
  possible: !!kit,
  /** The channel names for calls, messages and news as this phone has them, so the server can use them. */
  names: (): Partial<Record<'call' | 'message' | 'news', string>> => (kit ? { call: channel('ringing'), message: channel('talk'), news: channel('news') } : {}),
  /** After another tune was chosen. */
  async tune() {
    if (ready) await channels().catch(() => undefined);
  },
  /** Once after signing in. True when this phone can show the rich kind. */
  async prepare(act: Answers, go: typeof open) {
    if (!kit) return false;
    answers = act;
    open = go;
    try {
      const { AndroidImportance } = kit;
      const n = kit.default;
      await loadTunes();
      await channels();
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
