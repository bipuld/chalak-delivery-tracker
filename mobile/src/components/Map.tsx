import { useEffect, useRef, useState} from 'react';
import { Linking, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { API_URL } from '@/lib/config';
import { mapPage, useOnMap, toScript, type MapMessage, type MapProps } from './mapPage';
import { useT } from '@/lib/i18n';
import { useRegion } from '@/lib/region';
import { useColors } from '@/lib/theme';

// The base address gives map tiles a referrer, which map services ask for.

export function Map({ markers: given, path, fitKey, view: wish, controls, follow, room, onMarker, onPress, label }: MapProps) {
  const [source] = useState(() => ({ html: mapPage(), baseUrl: API_URL }));
  const { dark, map } = useColors();
  const tr = useT();
  const home = useRegion().box;
  const { markers, view: place, onLocate } = useOnMap(given, wish);
  const text = { in: tr('map.in'), out: tr('map.out'), fit: tr('map.fit'), nepal: tr('map.country'), here: tr('here.show'), deep: tr('map.deep'), none: tr('map.none') };
  const view = useRef<WebView<object>>(null);
  const [ready, setReady] = useState(false);
  const state = toScript({ markers, path, fitKey, view: place, controls, follow, room, home, dark, text });

  useEffect(() => {
    if (ready) view.current?.injectJavaScript(`apply(${state});true;`);
  }, [ready, state]);

  return (
    <View style={{ flex: 1 }} accessible accessibilityLabel={label}>
      <WebView<object>
        ref={view} source={source} originWhitelist={['*']} style={{ backgroundColor: map }}
        setSupportMultipleWindows={false} scrollEnabled={false} overScrollMode="never" mixedContentMode="compatibility" nestedScrollEnabled
        onMessage={(e) => {
          const m: MapMessage = JSON.parse(e.nativeEvent.data);
          if (m.type === 'ready') setReady(true);
          else if (m.type === 'locate') onLocate();
          else if (m.type === 'marker') m.id !== 'you' && onMarker?.(m.id);
          else onPress?.(m.lat, m.lng);
        }}
        onShouldStartLoadWithRequest={({ url }) => {
          if (url.startsWith('about:') || url.startsWith('data:') || url.startsWith('blob:') || url.replace(/\/$/, '') === API_URL) return true;
          void Linking.openURL(url); // the attribution link belongs in the browser
          return false;
        }}
        onContentProcessDidTerminate={() => {
          setReady(false);
          view.current?.reload();
        }}
      />
    </View>
  );
}
