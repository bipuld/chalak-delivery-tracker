import { TILE_URL } from '@/lib/config';
import { LEAFLET_CSS, LEAFLET_JS } from './leaflet.generated';

export interface Marker {
  id: string; lat: number; lng: number; look: 'driver' | 'delivery' | 'faded'; label?: string; selected?: boolean;
}
export interface MapState {
  markers: Marker[];
  path?: [number, number][];
  /** The view is set again only when this changes, so the map never fights the person's finger. */
  fitKey: string;
}
export interface Themed { dark: boolean }
export interface MapProps extends MapState {
  onMarker?: (id: string) => void;
  onPress?: (lat: number, lng: number) => void;
  label: string;
}
export type MapMessage = { type: 'ready' } | { type: 'marker'; id: string } | { type: 'press'; lat: number; lng: number };

/** Safe to place inside a <script>. */
export const toScript = (v: unknown) =>
  JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/** One map page for iOS, Android and web. OpenStreetMap needs no API key. */
export const MAP_PAGE = `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<meta name="referrer" content="strict-origin-when-cross-origin">
<style>${LEAFLET_CSS}
html,body,#map{height:100%;margin:0;background:#e6eaec}
.leaflet-container{font:13px system-ui,sans-serif}
.m{position:absolute;transform:translate(-50%,-50%);display:flex;align-items:center;justify-content:center;width:44px;height:44px}
.m i{display:block;box-sizing:border-box}
body.dark,body.dark #map{background:#1A1E22}
body.dark .leaflet-tile-pane{filter:invert(1) hue-rotate(180deg) brightness(.85) contrast(.9) saturate(.6)}
body.dark .leaflet-control-attribution{background:#16191Cd9;color:#A0A8B0}body.dark .leaflet-control-attribution a{color:#A0A8B0}
.driver i{width:24px;height:24px;border-radius:50%;background:#FF7A2F;border:5px solid #14171A;box-shadow:0 0 0 2px #fff}
.delivery i{width:18px;height:18px;border-radius:4px;background:#14171A;border:3px solid #fff;box-shadow:0 1px 4px #0007}
.faded i{width:14px;height:14px;border-radius:50%;background:#fff;border:4px solid #5C6770}
.on i{transform:scale(1.35)}
.m span{position:absolute;top:38px;white-space:nowrap;background:#14171A;color:#fff;font-weight:700;padding:2px 8px;border-radius:4px}
</style></head><body><div id="map"></div><script>${LEAFLET_JS}</script><script>
var send=function(m){var s=JSON.stringify(m);window.ReactNativeWebView?window.ReactNativeWebView.postMessage(s):parent.postMessage(s,'*')};
var map=L.map('map',{zoomControl:false}).setView([27.694,84.427],13);
L.tileLayer(${toScript(TILE_URL)},{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>'}).addTo(map);
map.attributionControl.setPrefix(false);
var shown={},path=null,fitted=null;
function icon(m){var d=document.createElement('div');d.className='m '+m.look+(m.selected?' on':'');d.appendChild(document.createElement('i'));
 if(m.label){var s=document.createElement('span');s.textContent=m.label;d.appendChild(s)}
 return L.divIcon({className:'',html:d,iconSize:[0,0]})}
function apply(s){
 var keep={};document.body.className=s.dark?'dark':'';
 s.markers.forEach(function(m){keep[m.id]=1;var sig=m.look+'|'+m.selected+'|'+m.label,k=shown[m.id];
  if(!k){k=shown[m.id]={at:L.marker([m.lat,m.lng],{icon:icon(m),zIndexOffset:m.look==='driver'?500:0,alt:m.label||''}).addTo(map),sig:sig};
   k.at.on('click',function(){send({type:'marker',id:m.id})})}
  else{k.at.setLatLng([m.lat,m.lng]);if(k.sig!==sig){k.at.setIcon(icon(m));k.sig=sig}}});
 Object.keys(shown).forEach(function(id){if(!keep[id]){shown[id].at.remove();delete shown[id]}});
 if(path){path.remove();path=null}
 if(s.path&&s.path.length>1)path=L.polyline(s.path,{color:s.dark?'#FF8A45':'#14171A',weight:5,opacity:.9}).addTo(map);
 var pts=(s.path||[]).concat(s.markers.map(function(m){return[m.lat,m.lng]}));
 if(pts.length&&fitted!==s.fitKey){fitted=s.fitKey;map.fitBounds(pts,{padding:[48,48],maxZoom:15,animate:false})}
}
map.on('click',function(e){send({type:'press',lat:e.latlng.lat,lng:e.latlng.lng})});
window.addEventListener('message',function(e){if(e.source===parent&&e.data&&e.data.chalak)apply(e.data.chalak)});
send({type:'ready'});
</script></body></html>`;
