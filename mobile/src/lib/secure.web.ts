export const getSecret = async (key: string) => localStorage.getItem(key);
export const setSecret = async (key: string, value: string) => localStorage.setItem(key, value);
export const deleteSecret = async (key: string) => localStorage.removeItem(key);
