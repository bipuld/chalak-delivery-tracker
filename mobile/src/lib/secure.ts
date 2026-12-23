import * as SecureStore from 'expo-secure-store';

// Readable while the phone is locked (after its first unlock), because a trip
// keeps sending positions with the screen off.
const options = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

export const getSecret = (key: string) => SecureStore.getItemAsync(key, options);
export const setSecret = (key: string, value: string) => SecureStore.setItemAsync(key, value, options);
export const deleteSecret = (key: string) => SecureStore.deleteItemAsync(key, options);
