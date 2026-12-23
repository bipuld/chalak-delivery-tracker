import { useEffect, useRef, useState } from 'react';

import { newTicket } from '@/lib/calls';
import { API_URL } from '@/lib/config';
import type { FrameProps } from './CallFrame';

export function CallFrame({ call, start, onEnd, onMoved }: FrameProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const end = useRef({ onEnd, onMoved });
  useEffect(() => {
    end.current = { onEnd, onMoved };
  });
  useEffect(() => {
    if (ready && start) frame.current?.contentWindow?.postMessage({ chalakCall: start }, API_URL);
  }, [ready, start]);
  useEffect(() => {
    const tell = (m: object) => frame.current?.contentWindow?.postMessage(m, API_URL);
    const fresh = () => void newTicket(call).then((chalakTicket) => tell({ chalakTicket })).catch(() => setTimeout(fresh, 3000));
    const listen = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow || e.origin !== API_URL || typeof e.data !== 'string') return;
      const kind = JSON.parse(e.data).call;
      if (kind === 'ready') setReady(true);
      if (kind === 'ticket') fresh();
      if (kind === 'end') end.current.onEnd();
      if (kind === 'moved') end.current.onMoved();
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [call]);
  return <iframe ref={frame} title="Call" src={`${API_URL}/call/${call}/`} allow={`camera ${API_URL}; microphone ${API_URL}; autoplay`} style={{ border: 0, width: '100%', height: '100%', flex: 1 }} />;
}
