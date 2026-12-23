import { router } from 'expo-router';

/** Back to where the person came from, or home when the page was opened straight from an address. */
export const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));
