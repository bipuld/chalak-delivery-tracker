import type { Href } from 'expo-router';
import type { ComponentProps } from 'react';
import type MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';

import type { Key } from './i18n';
import type { Colors } from './theme';

type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];
/** As in backend/core/notify.py. News of the group "alert" cannot be switched off. */
export type Group = 'work' | 'road' | 'money' | 'people' | 'alert';
export const GROUPS: { id: Group; label: Key; hint: Key; icon: IconName }[] = [
  { id: 'alert', label: 'group.alert', hint: 'group.alertHint', icon: 'eye-outline' },
  { id: 'work', label: 'group.work', hint: 'group.workHint', icon: 'package-variant-closed' },
  { id: 'road', label: 'group.road', hint: 'group.roadHint', icon: 'steering' },
  { id: 'money', label: 'group.money', hint: 'group.moneyHint', icon: 'cash-multiple' },
  { id: 'people', label: 'group.people', hint: 'group.peopleHint', icon: 'account-group-outline' },
];

/** `sign`: the picture outside the app, in backend/core/static/core/notice. `mark`: the small round sign on a photo. */
export interface Look { icon: IconName; tile: keyof Colors; mark: string; sign: string; action?: Key; urgent?: boolean }
const GREEN = '#1FA85C', RED = '#D5312B', VIOLET = '#5B47C9', BLUE = '#2857CF', ORANGE = '#FF6A1F', BROWN = '#8F5300', GREY = '#5C646C';
const cash: Look = { icon: 'cash-multiple', tile: 'butter', mark: BROWN, sign: 'cash' };
const looks: Record<string, Look> = {
  delivered: { icon: 'check-bold', tile: 'mint', mark: GREEN, sign: 'delivered' },
  failed: { icon: 'alert', tile: 'rose', mark: RED, sign: 'failed', action: 'notice.open' },
  ordered: { icon: 'cart-arrow-down', tile: 'lilac', mark: VIOLET, sign: 'package', action: 'notice.driver', urgent: true },
  assigned: { icon: 'package-variant-closed', tile: 'lilac', mark: VIOLET, sign: 'package', action: 'notice.open' },
  unassigned: { icon: 'package-variant-remove', tile: 'press', mark: GREY, sign: 'off' },
  cancelled: { icon: 'package-variant-remove', tile: 'press', mark: GREY, sign: 'off' },
  duty_on: { icon: 'steering', tile: 'sky', mark: BLUE, sign: 'road', action: 'notice.map' },
  driving: { icon: 'steering', tile: 'sky', mark: BLUE, sign: 'road', action: 'notice.map' },
  set_off: { icon: 'truck-fast', tile: 'sky', mark: ORANGE, sign: 'go' },
  identity_new: { icon: 'shield-account', tile: 'lilac', mark: VIOLET, sign: 'shield', action: 'notice.review' },
  identity_ok: { icon: 'shield-check', tile: 'mint', mark: GREEN, sign: 'shield' },
  identity_no: { icon: 'shield-alert', tile: 'rose', mark: RED, sign: 'shield', action: 'notice.open' },
  reset_ask: { icon: 'lock-question', tile: 'butter', mark: BROWN, sign: 'device', action: 'notice.team' },
  new_device: { icon: 'cellphone-lock', tile: 'butter', mark: BROWN, sign: 'device', action: 'notice.team' },
  missed_call: { icon: 'phone-missed', tile: 'rose', mark: RED, sign: 'missed', action: 'notice.back' },
  check: { icon: 'eye', tile: 'rose', mark: RED, sign: 'check', action: 'notice.look', urgent: true },
  fake_gps: { icon: 'map-marker-alert', tile: 'rose', mark: RED, sign: 'check', action: 'notice.map', urgent: true },
  cash_given: { ...cash, action: 'notice.count' },
  cash_wrong: { ...cash, action: 'notice.look', urgent: true },
  message: { icon: 'message-text', tile: 'lilac', mark: ORANGE, sign: 'message' },
};
export const lookOf = (kind = ''): Look => looks[kind] ?? (kind.startsWith('cash') ? cash : { icon: 'bell', tile: 'lanePale', mark: ORANGE, sign: 'bell' });

const kinds: Record<Group, string[]> = {
  work: ['ordered', 'assigned', 'unassigned', 'cancelled', 'delivered', 'failed'], road: ['duty_on', 'set_off', 'driving'], money: [],
  people: ['identity_new', 'identity_ok', 'identity_no', 'reset_ask', 'new_device', 'missed_call'], alert: ['check', 'fake_gps'],
};
export const groupOf = (kind = ''): Group | undefined => (kind.startsWith('cash') ? 'money' : GROUPS.find((g) => kinds[g.id].includes(kind))?.id);

interface Where { kind: string; delivery?: number | null; person?: number | null }
/** Where a tap leads. A driver has no team and no map of everyone. */
export function hrefOf({ kind, delivery, person }: Where, office: boolean): Href | undefined {
  if (kind.startsWith('cash')) return '/cash';
  if (delivery) return { pathname: '/delivery/[id]', params: { id: String(delivery) } };
  if (kind === 'missed_call') return person ? { pathname: '/person/[id]', params: { id: String(person) } } : undefined;
  if (kind === 'identity_no' || kind === 'identity_ok') return '/identity';
  if (!office) return undefined;
  if (kind === 'identity_new' && person) return { pathname: '/identity-check/[id]', params: { id: String(person) } };
  if (kind === 'duty_on' || kind === 'driving' || kind === 'fake_gps') return person ? { pathname: '/map', params: { driver: String(person) } } : '/map';
  if (kind === 'identity_new' || kind === 'reset_ask' || kind === 'new_device') return '/team';
  return undefined;
}

/** The same as an address, for a notification outside the app. */
export function pathOf(href?: Href) {
  if (!href) return '/notices';
  if (typeof href === 'string') return href;
  const params = { ...(href.params as Record<string, string>) };
  const path = String(href.pathname).replace(/\[(\w+)\]/g, (_, k: string) => { const v = params[k]; delete params[k]; return encodeURIComponent(v); });
  const rest = new URLSearchParams(params).toString();
  return rest ? `${path}?${rest}` : path;
}
