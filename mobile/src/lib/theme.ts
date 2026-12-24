import AsyncStorage from '@react-native-async-storage/async-storage';
import { useColorScheme } from 'react-native';
import { create } from 'zustand';

/** Paper and ink, one bright orange for the thing to do next, and soft tiles for numbers. */
const light = {
  dark: false,
  text: '#14171A', soft: '#5C646C', line: '#ECEDEF', edge: '#C9CED3',
  page: '#F2F3F5', card: '#FFFFFF', press: '#E9EBEE', map: '#E3E6E9',
  main: '#14171A', onMain: '#FFFFFF', mainPale: '#E9EBEE',
  sign: '#14171A', onSign: '#FFFFFF', signSoft: '#B4BBC2', signLine: '#FFFFFF2B',
  lane: '#FF6A1F', onLane: '#1B0E05', lanePale: '#FFE9DC',
  bubble: '#DDD4FF', onBubble: '#17132B', online: '#1FB866',
  green: '#0E7747', greenPale: '#DDF5E8', red: '#CB2B2B', redPale: '#FDE6E5', blue: '#2857CF', bluePale: '#E1EAFF', amber: '#8F5300', amberPale: '#FFEFCF',
  lilac: '#DDD4FF', mint: '#C3F0D7', sky: '#C9E3FF', butter: '#FFE699', rose: '#FFD2D9', onTile: '#14171A',
};
export type Colors = typeof light;
const dark: Colors = {
  dark: true,
  text: '#F3F5F6', soft: '#A0A8B0', line: '#23272B', edge: '#444B52',
  page: '#0B0D0F', card: '#16191C', press: '#22272B', map: '#1A1E22',
  main: '#F3F5F6', onMain: '#14171A', mainPale: '#262B30',
  sign: '#1D2226', onSign: '#FFFFFF', signSoft: '#A9B1B9', signLine: '#FFFFFF24',
  lane: '#FF7A35', onLane: '#1B0E05', lanePale: '#3B2416',
  bubble: '#4A3E97', onBubble: '#FFFFFF', online: '#2BD07A',
  green: '#5BD99A', greenPale: '#14352A', red: '#FF8981', redPale: '#43211F', blue: '#93B8FF', bluePale: '#1C2A4A', amber: '#F5C063', amberPale: '#3B2D10',
  lilac: '#BDAEFF', mint: '#93E0B6', sky: '#9DCBFF', butter: '#FFD869', rose: '#FFB2BD', onTile: '#14171A',
};

export type Mode = 'auto' | 'light' | 'dark';
export const useMode = create<{ mode: Mode }>(() => ({ mode: 'auto' }));
export async function loadMode() {
  const saved = await AsyncStorage.getItem('theme');
  if (saved === 'light' || saved === 'dark') useMode.setState({ mode: saved });
}
export function setMode(mode: Mode) {
  useMode.setState({ mode });
  void AsyncStorage.setItem('theme', mode);
}
export function useColors() {
  const system = useColorScheme();
  const mode = useMode((s) => s.mode);
  return (mode === 'auto' ? system === 'dark' : mode === 'dark') ? dark : light;
}

/** A tile colour that stays the same for the same name. */
export function tileOf(name: string, color: Colors) {
  const tiles = [color.lilac, color.mint, color.sky, color.butter, color.rose];
  let n = 0;
  for (const c of name) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return tiles[n % tiles.length];
}
