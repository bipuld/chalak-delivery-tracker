import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { Platform, Vibration } from 'react-native';

const files = { notice: require('../../assets/sounds/notice.wav'), ring: require('../../assets/sounds/ring.wav') };
const players: Partial<Record<keyof typeof files, AudioPlayer>> = {};

function player(name: keyof typeof files) {
  if (!players[name]) {
    if (Platform.OS !== 'web') void setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' });
    players[name] = createAudioPlayer(files[name]);
  }
  return players[name]!;
}

/** Sound is a help, never a reason to fail: browsers block it until the first click. */
export function play(name: keyof typeof files) {
  try {
    const p = player(name);
    void Promise.resolve(p.seekTo(0)).then(() => p.play()).catch(() => undefined);
  } catch {
    // no sound here
  }
}
export function startRing(vibrate: boolean) {
  try {
    const p = player('ring');
    p.loop = true;
    p.play();
  } catch {
    // no sound here
  }
  if (vibrate && Platform.OS !== 'web') Vibration.vibrate([0, 700, 900], true);
}
export function stopRing() {
  try {
    players.ring?.pause();
    void players.ring?.seekTo(0);
  } catch {
    // was not playing
  }
  if (Platform.OS !== 'web') Vibration.cancel();
}
