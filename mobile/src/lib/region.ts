import { create } from 'zustand';

import countries from './countries.json';

/** What differs between countries. The same file is in backend/core/data. */
export interface Region {
  code: string; name: string; sign: string; dial: string; zones: string[]; box: [number, number, number, number]; locale: string;
  miles: boolean; fahrenheit: boolean; clock12: boolean; lakh: boolean;
  vehicles: string[]; ids: string[]; example: string;
}
interface Row { name: string; currency: string; sign: string; dial: string; zones: string[]; box: number[]; miles?: number; fahrenheit?: number; clock12?: number; lakh?: number }
const rows = countries as Record<string, Row>;

const USUAL = ['car', 'van', 'pickup', 'truck', 'bike', 'scooter', 'cycle'];
/** Where motorbikes carry most parcels, and three-wheelers are common. */
const RIDERS = new Set(['NP', 'IN', 'BD', 'PK', 'LK', 'MM', 'TH', 'KH', 'LA', 'VN', 'ID', 'PH', 'MY', 'KE', 'UG', 'TZ', 'RW', 'NG', 'GH', 'ET', 'EG', 'SD', 'PE', 'GT', 'HN', 'SV', 'NI', 'DO', 'CO']);
const ENGLISH = new Set(['US', 'GB', 'AU', 'CA', 'NZ', 'IE', 'IN', 'ZA']);

const made = new Map<string, Region>();
function make(code: string): Region {
  const r = rows[code];
  return {
    code, name: r.name, sign: r.sign, dial: r.dial, zones: r.zones, box: r.box as Region['box'], locale: ENGLISH.has(code) ? `en-${code}` : 'en-GB',
    miles: !!r.miles, fahrenheit: !!r.fahrenheit, clock12: !!r.clock12, lakh: !!r.lakh,
    vehicles: RIDERS.has(code) ? ['bike', 'scooter', 'cycle', 'car', 'auto', 'van', 'pickup', 'truck'] : USUAL,
    ids: code === 'NP' ? ['citizenship', 'national_id', 'passport'] : code === 'US' ? ['state_id', 'passport'] : ['national_id', 'passport'],
    example: code === 'NP' ? '98XXXXXXXX' : code === 'US' ? '(212) 555-0142' : `+${r.dial}`,
  };
}
export function regionOf(code: string): Region {
  const known = rows[code] ? code : 'US';
  if (!made.has(known)) made.set(known, make(known));
  return made.get(known)!;
}
export const COUNTRIES = Object.keys(rows).map((code) => ({ value: code, label: rows[code].name }));

/** The time zone of this device, such as America/Chicago. */
export const myZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
};
/** The language this device is set to, such as es-US. */
export const reads = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale || '';
  } catch {
    return '';
  }
};
/** Before anyone has signed in, the clock tells where we are. Some phones still use the old names. */
const OLD: Record<string, string> = { 'Asia/Katmandu': 'NP', 'Asia/Calcutta': 'IN', 'Asia/Saigon': 'VN', 'Asia/Rangoon': 'MM', 'Europe/Kiev': 'UA' };
const guess = () => {
  const zone = myZone();
  return OLD[zone] ?? Object.keys(rows).find((code) => rows[code].zones.includes(zone)) ?? 'US';
};

const useStore = create<{ country: string }>(() => ({ country: guess() }));
export const setCountry = (country?: string) => useStore.setState({ country: country && rows[country] ? country : guess() });
export const region = () => regionOf(useStore.getState().country);
export const useRegion = () => regionOf(useStore((s) => s.country));

/** (512) 555-0142 for a number of one's own country in North America, +44 7911123456 for others. */
export function phoneText(phone: string) {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(phone);
  if (m) return region().dial === '1' ? `(${m[1]}) ${m[2]}-${m[3]}` : `+1 ${m[1]} ${m[2]} ${m[3]}`;
  const { dial } = region();
  return phone.startsWith(`+${dial}`) ? `+${dial} ${phone.slice(dial.length + 1)}` : phone;
}
/** Temperatures come in Celsius. */
export const degrees = (celsius: number) => `${Math.round(region().fahrenheit ? celsius * 1.8 + 32 : celsius)}°`;
