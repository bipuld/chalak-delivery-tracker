import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

import { standIn } from './live';
import { rich } from './rich';

/** Whether calls ring while the app waits in the background. On, unless the person switched it off. */
export const useStay = create<{ on: boolean }>(() => ({ on: true }));
export async function startStay() {
  const on = (await AsyncStorage.getItem('stay').catch(() => null)) !== 'off';
  useStay.setState({ on });
  if (on) await rich.stay(true, standIn);
}
export const stopStay = () => rich.stay(false, standIn);
export async function setStay(on: boolean) {
  useStay.setState({ on });
  await AsyncStorage.setItem('stay', on ? 'on' : 'off').catch(() => undefined);
  await rich.stay(on, standIn);
}
