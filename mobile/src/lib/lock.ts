import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Local from 'expo-local-authentication';
import { Platform } from 'react-native';
import { create } from 'zustand';

const KEY = 'app-lock';
/** Asks for the phone's own fingerprint, face or PIN. Nothing about it leaves the phone. */
export const useLock = create<{ enabled: boolean; locked: boolean }>(() => ({ enabled: false, locked: false }));

export async function canLock() {
  if (Platform.OS === 'web') return false;
  return (await Local.getEnrolledLevelAsync()) !== Local.SecurityLevel.NONE;
}
export async function loadLock() {
  const enabled = Platform.OS !== 'web' && (await AsyncStorage.getItem(KEY)) === '1';
  useLock.setState({ enabled, locked: enabled });
}
export async function unlock(reason: string) {
  const ok = (await Local.authenticateAsync({ promptMessage: reason })).success;
  if (ok) useLock.setState({ locked: false });
  return ok;
}
export async function setLock(enabled: boolean, reason: string) {
  if (!(await Local.authenticateAsync({ promptMessage: reason })).success) return;
  await AsyncStorage.setItem(KEY, enabled ? '1' : '0');
  useLock.setState({ enabled, locked: false });
}
