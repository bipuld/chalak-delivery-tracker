/** Notifications of the browser. Only on the web, see webPush.web.ts. */
export interface News { title: string; body: string; kind?: string; photo?: string; vehicle?: string; url?: string; chat?: string; call?: string }
export type Permit = 'no' | 'ask' | 'on' | 'blocked';
export const permit = (): Permit => 'no';
export const askWeb = async (): Promise<Permit> => 'no';
export const startWeb = async () => undefined as void;
export const stopWeb = async () => undefined as void;
/** Shows a notification outside the page. False when the browser cannot. */
export const showOutside = (_: News) => false;
/** Tells the service worker what must stay silent while Chalak is closed. */
export const hush = () => undefined as void;
export const hideOutside = (_: string) => undefined as void;
