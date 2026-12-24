import { useState } from 'react';

import { locate, useMyPlace, usePlaceName } from '@/lib/here';
import { useT } from '@/lib/i18n';
import { toast } from '@/lib/toasts';
import { API_URL, MAP_STYLE, MAP_STYLE_DARK, TILE_URL } from '@/lib/config';
import type { VehicleKind } from '@/lib/types';
import { MAP_CSS, MAP_JS } from './map.generated';

export interface Marker {
  id: string; lat: number; lng: number; look: 'driver' | 'delivery' | 'faded' | 'me'; label?: string; selected?: boolean;
  /** For a driver: what they drive, their photo, whether they move, and whether the position is old. */
  kind?: VehicleKind; photo?: string; moving?: boolean; stale?: boolean;
}
export interface MapState {
  markers: Marker[];
  path?: [number, number][];
  /** The view is set again only when this changes, so the map never fights the person's finger. */
  fitKey: string;
  /** Flies there when the key changes, for example to a place that was searched for. */
  view?: { lat: number; lng: number; zoom: number; key: string } | null;
  /** Keeps the vehicle in the picture. */
  follow?: boolean;
  /** Parts of the map that a panel covers, in points. */
  room?: { top?: number; bottom?: number; left?: number };
  /** Buttons for zoom, the whole country and 3D. */
  controls?: boolean;
}
export interface MapProps extends MapState {
  onMarker?: (id: string) => void;
  onPress?: (lat: number, lng: number) => void;
  label: string;
}
export type MapMessage = { type: 'ready' } | { type: 'marker'; id: string } | { type: 'locate' } | { type: 'press'; lat: number; lng: number };

/** Safe to place inside a <script>. */
export const toScript = (v: unknown) =>
  JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

export const photoUrl = (path?: string) => (path ? API_URL + path : '');

let page = '';
/** One map page for iOS, Android and web. */
export function mapPage() {
  page ||= `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<meta name="referrer" content="strict-origin-when-cross-origin">
<style>${MAP_CSS}
html,body,#map{height:100%;margin:0;background:#e3e6e9}body.dark,body.dark #map{background:#1a1e22;color:#f3f5f6}</style>
</head><body><div id="map"></div><script>${MAP_JS}</script><script>
var send=function(m){var s=JSON.stringify(m);window.ReactNativeWebView?window.ReactNativeWebView.postMessage(s):parent.postMessage(s,'*')};
var apply=chalakMap(document.getElementById('map'),{light:${toScript(MAP_STYLE)},dark:${toScript(MAP_STYLE_DARK)},tiles:${toScript(TILE_URL)},send:send,here:true});
window.addEventListener('message',function(e){if(e.source===parent&&e.data&&e.data.chalak)apply(e.data.chalak)});
send({type:'ready'});
</script></body></html>`;
  return page;
}

/** Adds "you are here" to a map, and flies there when its button is pressed. */
export function useOnMap(markers: Marker[], view: MapState['view']) {
  const tr = useT();
  const here = useMyPlace();
  const name = usePlaceName(here);
  const [mine, setMine] = useState<MapState['view']>(null);
  const [shown, setShown] = useState(view?.key);
  if (view?.key !== shown) {
    setShown(view?.key); // a newer wish of the screen wins
    setMine(null);
  }
  const driving = markers.some((m) => m.id === 'me' || m.id === 'v');
  const all = here && !driving ? [...markers, { id: 'you', lat: here.lat, lng: here.lng, look: 'me' as const, label: name ? tr('here.at', { place: name }) : tr('here.you') }] : markers;
  const onLocate = () =>
    void locate(true).then((h) => {
      if (h) setMine({ lat: h.lat, lng: h.lng, zoom: 16, key: `me${h.at}` });
      else toast(tr('here.cannot'), tr('here.allow'));
    });
  return { markers: all, view: mine ?? view, onLocate };
}
