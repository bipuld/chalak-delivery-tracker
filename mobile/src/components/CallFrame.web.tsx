import { useEffect, useRef } from 'react';

import { API_URL } from '@/lib/config';
import type { FrameProps } from './CallFrame';

export function CallFrame({ call, start, onEnd }: FrameProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const latest = useRef({ start, onEnd });
  useEffect(() => {
    latest.current = { start, onEnd };
  });
  useEffect(() => {
    const listen = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.origin !== API_URL || typeof e.data !== 'string') return;
      const kind = JSON.parse(e.data).call;
      if (kind === 'ready') frame.current?.contentWindow?.postMessage({ chalakCall: latest.current.start }, API_URL);
      if (kind === 'end') latest.current.onEnd();
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, []);
  return <iframe ref={frame} title="Call" src={`${API_URL}/call/${call}/`} allow={`camera ${API_URL}; microphone ${API_URL}; autoplay`} style={{ border: 0, width: '100%', height: '100%', flex: 1 }} />;
}
