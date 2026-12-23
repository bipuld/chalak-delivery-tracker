import AsyncStorage from '@react-native-async-storage/async-storage';
import { useColorScheme } from 'react-native';
import { create } from 'zustand';

/** Highway signs: green boards, white letters, yellow lane lines on asphalt. */
const light = {
  dark: false,
  text: '#14201B', soft: '#56655E', line: '#DEE5E1', edge: '#A9B6AF',
  page: '#F1F5F3', card: '#FFFFFF', press: '#E8EEEB', map: '#E3EAE6',
  main: '#00694B', onMain: '#FFFFFF', mainPale: '#DDF0E8',
  sign: '#00573E', onSign: '#FFFFFF', signSoft: '#BFE0D3', signLine: '#FFFFFF3D',
  lane: '#FFC20E', onLane: '#1B1700', lanePale: '#FFF3CC',
  green: '#0B7A4B', red: '#C52A25', redPale: '#FCE6E4', blue: '#1F5FBF', amber: '#875A00',
};
export type Colors = typeof light;
const dark: Colors = {
  dark: true,
  text: '#EAF1ED', soft: '#9DADA5', line: '#26332D', edge: '#4B5C54',
  page: '#0E1512', card: '#17211C', press: '#1F2C26', map: '#1A2420',
  main: '#3CC493', onMain: '#04251A', mainPale: '#14392C',
  sign: '#0A3F2E', onSign: '#FFFFFF', signSoft: '#A3CFBE', signLine: '#FFFFFF2E',
  lane: '#FFC20E', onLane: '#1B1700', lanePale: '#3A2F0B',
  green: '#4BCB91', red: '#FF8078', redPale: '#41201E', blue: '#86B4FF', amber: '#F1BE55',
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
