import { useEffect, useRef } from 'react';

import { api } from './api';

export interface CodeTicket { ticket: string }

/** The email with a code leaves in the background. This hears if it could not be sent, while the person waits for it. */
export function useCodeSent(ticket: string | undefined, onFail: () => void) {
  const fail = useRef(onFail);
  useEffect(() => { fail.current = onFail; });
  useEffect(() => {
    if (!ticket) return;
    let over = false;
    const timers = [1500, 5000, 12000, 30000, 75000, 120000].map((ms) =>
      setTimeout(async () => {
        if (over) return;
        const r = await api<{ failed: boolean }>('/api/auth/code-sent/', { method: 'POST', auth: false, body: { ticket } }).catch(() => null);
        if (over || !r?.failed) return;
        over = true;
        fail.current();
      }, ms),
    );
    return () => { over = true; timers.forEach(clearTimeout); };
  }, [ticket]);
}
