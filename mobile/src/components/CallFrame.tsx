import { useEffect, useRef, useState } from 'react';
import { PermissionsAndroid, Platform, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { API_URL } from '@/lib/config';
import { toScript } from './mapPage';

export interface FrameProps { call: string; start: object; onEnd: () => void }

/** The call page inside the app. It keeps its own sound and picture. */
export function CallFrame({ call, start, onEnd }: FrameProps) {
  const view = useRef<WebView<object>>(null);
  const [allowed, setAllowed] = useState(Platform.OS !== 'android');
  useEffect(() => {
    if (Platform.OS === 'android')
      void PermissionsAndroid.requestMultiple([PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, PermissionsAndroid.PERMISSIONS.CAMERA]).finally(() => setAllowed(true));
  }, []);
  if (!allowed) return <View style={{ flex: 1 }} />;
  return (
    <WebView<object>
      ref={view} source={{ uri: `${API_URL}/call/${call}/` }} style={{ flex: 1, backgroundColor: '#0D1512' }}
      allowsInlineMediaPlayback mediaPlaybackRequiresUserAction={false} mediaCapturePermissionGrantType="grant" allowsProtectedMedia
      onShouldStartLoadWithRequest={({ url }) => url.startsWith(`${API_URL}/call/`)}
      onMessage={(e) => {
        const kind = JSON.parse(e.nativeEvent.data).call;
        if (kind === 'ready') view.current?.injectJavaScript(`chalakStart(${toScript(start)});true;`);
        if (kind === 'end') onEnd();
      }}
    />
  );
}
