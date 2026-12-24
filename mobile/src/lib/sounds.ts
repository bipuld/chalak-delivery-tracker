import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { Platform, Vibration } from 'react-native';
import { create } from 'zustand';

const files = {
  ring: require('../../assets/sounds/ring.wav'),
  ring_marimba: require('../../assets/sounds/ring_marimba.wav'),
  ring_bells: require('../../assets/sounds/ring_bells.wav'),
  ring_soft: require('../../assets/sounds/ring_soft.wav'),
  ring_phone: require('../../assets/sounds/ring_phone.wav'),
  ring_pulse: require('../../assets/sounds/ring_pulse.wav'),
  notice: require('../../assets/sounds/notice.wav'),
  note_drop: require('../../assets/sounds/note_drop.wav'),
  note_bell: require('../../assets/sounds/note_bell.wav'),
  note_wood: require('../../assets/sounds/note_wood.wav'),
  note_up: require('../../assets/sounds/note_up.wav'),
  note_soft: require('../../assets/sounds/note_soft.wav'),
  calling: require('../../assets/sounds/calling.wav'),
  sent: require('../../assets/sounds/sent.wav'),
};
type File = keyof typeof files;
const players: Partial<Record<File, AudioPlayer>> = {};

/** The tunes to choose from. Android finds them under the same names, see app.json. */
export const RINGS = ['ring', 'ring_marimba', 'ring_bells', 'ring_soft', 'ring_phone', 'ring_pulse', 'off'] as const;
export const NOTES = ['notice', 'note_drop', 'note_bell', 'note_wood', 'note_up', 'note_soft', 'off'] as const;
export type Ring = (typeof RINGS)[number];
export type Note = (typeof NOTES)[number];
export interface Tunes { call: Ring; message: Note; news: Note }
export type Kind = keyof Tunes;
const usual: Tunes = { call: 'ring', message: 'notice', news: 'notice' };

/** Told apart in the pocket: a call goes on, a message knocks twice, news once. Pause first, then buzz, pause, buzz. */
const BUZZ: Record<Kind, number[]> = { call: [0, 700, 900], message: [0, 120, 90, 160], news: [0, 260] };
/** The kinds that must not vibrate. */
export const useStill = create<{ still: Kind[] }>(() => ({ still: [] }));
export const buzzes = (kind: Kind) => !useStill.getState().still.includes(kind);
export function setBuzz(kind: Kind, on: boolean) {
  const still = [...useStill.getState().still.filter((x) => x !== kind), ...(on ? [] : [kind])];
  useStill.setState({ still });
  void AsyncStorage.setItem('still', JSON.stringify(still)).catch(() => undefined);
  if (on) buzz(kind);
}
function buzz(kind: Kind, round = false) {
  if (!buzzes(kind)) return;
  try {
    // Browsers begin with the buzz instead of the pause, and cannot go round.
    if (Platform.OS === 'web') navigator.vibrate?.(round ? Array.from({ length: 24 }, () => BUZZ[kind].slice(1)).flat() : BUZZ[kind].slice(1));
    else Vibration.vibrate(BUZZ[kind], round);
  } catch {
    // a computer, or a browser before the first tap
  }
}

/** What this device plays. Kept on the device, so the phone and the office computer can differ. */
export const useTunes = create<Tunes>(() => usual);
export async function loadTunes() {
  try {
    const still = JSON.parse((await AsyncStorage.getItem('still')) ?? '[]') as Kind[];
    useStill.setState({ still: (Object.keys(usual) as Kind[]).filter((k) => still.includes(k)) });
    const kept = JSON.parse((await AsyncStorage.getItem('tunes')) ?? '{}') as Partial<Tunes>;
    useTunes.setState({
      call: RINGS.find((x) => x === kept.call) ?? usual.call,
      message: NOTES.find((x) => x === kept.message) ?? usual.message,
      news: NOTES.find((x) => x === kept.news) ?? usual.news,
    });
  } catch {
    // the usual ones
  }
}
export function chooseTune<K extends keyof Tunes>(what: K, tune: Tunes[K]) {
  useTunes.setState({ [what]: tune } as Partial<Tunes>);
  void AsyncStorage.setItem('tunes', JSON.stringify(useTunes.getState())).catch(() => undefined);
  taste(tune);
}

function player(name: File) {
  if (!players[name]) {
    if (Platform.OS !== 'web') void setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' });
    players[name] = createAudioPlayer(files[name]);
  }
  return players[name]!;
}
function rest(name: File) {
  try {
    players[name]?.pause();
    void players[name]?.seekTo(0);
  } catch {
    // was not playing
  }
}

/** Sound is a help, never a reason to fail: browsers block it until the first click. */
function start(name: File, loop = false) {
  try {
    const p = player(name);
    p.loop = loop;
    void Promise.resolve(p.seekTo(0)).then(() => p.play()).catch(() => undefined);
  } catch {
    // no sound here
  }
}
let rang = 0;
export function play(what: 'message' | 'news' | 'sent') {
  // Ten photos in a row ring once.
  if (what === 'message') {
    const again = Date.now() - rang < 3000;
    rang = Date.now();
    if (again) return;
  }
  const tune = what === 'sent' ? what : useTunes.getState()[what];
  if (tune !== 'off') start(tune);
  if (what !== 'sent') buzz(what);
}

/** Plays a tune once to hear what it is like. The next one stops it. */
let tasted: File | null = null;
function taste(tune: Ring | Note) {
  if (tasted) rest(tasted);
  tasted = null;
  if (tune === 'off' || ringing) return;
  start(tune);
  tasted = tune;
}

/** The tune for someone who is called, the quiet tone for the one who calls. */
let ringing: File | 'off' | null = null;
export function startRing(called: boolean) {
  stopRing();
  if (tasted) rest(tasted);
  tasted = null;
  ringing = called ? useTunes.getState().call : 'calling';
  if (ringing !== 'off') start(ringing, true);
  if (called) buzz('call', true);
}
export function stopRing() {
  if (ringing && ringing !== 'off') rest(ringing);
  ringing = null;
  try {
    Vibration.cancel();
  } catch {
    // nothing to stop
  }
}
