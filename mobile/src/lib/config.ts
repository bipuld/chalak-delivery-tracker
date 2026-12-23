import Constants from 'expo-constants';
import { Platform } from 'react-native';

function devServer() {
  // The computer running Metro is also where the backend runs in development.
  const host =
    Platform.OS === 'web' ? globalThis.location?.hostname : Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host ?? 'localhost'}:8000`;
}

export const API_URL = (process.env.EXPO_PUBLIC_API_URL || devServer()).replace(/\/+$/, '');
export const TILE_URL =
  process.env.EXPO_PUBLIC_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
