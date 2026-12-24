import { useEffect, useRef, useState } from 'react';

import { useT } from '@/lib/i18n';
import { useRegion } from '@/lib/region';
import { useColors } from '@/lib/theme';
import { mapPage, useOnMap, type MapMessage, type MapProps } from './mapPage';

export function Map({ markers: given, path, fitKey, view: wish, controls, follow, room, onMarker, onPress, label }: MapProps) {
  const { dark, map } = useColors();
  const tr = useT();
  const home = useRegion().box;
  const { markers, view: place, onLocate } = useOnMap(given, wish);
  const text = { in: tr('map.in'), out: tr('map.out'), fit: tr('map.fit'), nepal: tr('map.country'), here: tr('here.show'), deep: tr('map.deep'), none: tr('map.none') };
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const state = JSON.stringify({ markers, path, fitKey, view: place, controls, follow, room, home, dark, text });
  const handlers = useRef({ onMarker, onPress, onLocate });
  useEffect(() => {
    handlers.current = { onMarker, onPress, onLocate };
  });

  useEffect(() => {
    const listen = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || typeof e.data !== 'string') return;
      const m: MapMessage = JSON.parse(e.data);
      if (m.type === 'ready') setReady(true);
      else if (m.type === 'locate') handlers.current.onLocate();
      else if (m.type === 'marker') m.id !== 'you' && handlers.current.onMarker?.(m.id);
      else handlers.current.onPress?.(m.lat, m.lng);
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, []);
  useEffect(() => {
    if (ready) frame.current?.contentWindow?.postMessage({ chalak: JSON.parse(state) }, '*');
  }, [ready, state]);

  return <iframe ref={frame} title={label} srcDoc={mapPage()} style={{ border: 0, width: '100%', height: '100%', flex: 1, backgroundColor: map }} />;
}
