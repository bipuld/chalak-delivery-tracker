import { useEffect, useRef, useState} from 'react';
import { Linking, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { API_URL } from '@/lib/config';
import { MAP_PAGE, toScript, type MapMessage, type MapProps } from './mapPage';
import { useColors } from '@/lib/theme';

// The base address gives map tiles a referrer, which OpenStreetMap asks for.

export function Map({ markers, path, fitKey, onMarker, onPress, label }: MapProps) {
  const [source] = useState(() => ({ html: MAP_PAGE, baseUrl: API_URL }));
  const { dark, map } = useColors();
  const view = useRef<WebView<object>>(null);
  const [ready, setReady] = useState(false);
  const state = toScript({ markers, path, fitKey, dark });

  useEffect(() => {
    if (ready) view.current?.injectJavaScript(`apply(${state});true;`);
  }, [ready, state]);

  return (
    <View style={{ flex: 1 }} accessible accessibilityLabel={label}>
      <WebView<object>
        ref={view} source={source} originWhitelist={['*']} style={{ backgroundColor: map }}
        setSupportMultipleWindows={false} scrollEnabled={false} overScrollMode="never"
        onMessage={(e) => {
          const m: MapMessage = JSON.parse(e.nativeEvent.data);
          if (m.type === 'ready') setReady(true);
          else if (m.type === 'marker') onMarker?.(m.id);
          else onPress?.(m.lat, m.lng);
        }}
        onShouldStartLoadWithRequest={({ url }) => {
          if (url.startsWith('about:') || url.startsWith('data:') || url.replace(/\/$/, '') === API_URL) return true;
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
