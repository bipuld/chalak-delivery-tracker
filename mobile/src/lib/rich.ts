import type { Answers, PhoneNotice } from './push';

/** Notifications in the style of a messenger exist on Android only, in rich.android.ts. */
export const rich = {
  prepare: async (_act: Answers, _open: (data: PhoneNotice['data']) => void) => false,
  show: (_n: PhoneNotice) => false,
  tune: async () => {},
  hide: (_id: string) => {},
  stay: async (_on: boolean, _link: () => () => void) => {},
  possible: false,
};
