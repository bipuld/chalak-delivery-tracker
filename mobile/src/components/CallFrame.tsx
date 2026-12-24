import { requestRecordingPermissionsAsync } from 'expo-audio';
import { requestCameraPermissionsAsync } from 'expo-image-picker';
import { useKeepAwake } from 'expo-keep-awake';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';

import { newTicket } from '@/lib/calls';
import { API_URL } from '@/lib/config';
import { toScript } from './mapPage';

export interface FrameProps { call: string; video: boolean; start: object | null; onEnd: () => void; onMoved: () => void; onDenied: () => void }

/**
 * The call page inside the app. The app fetches the page and talks to the server
 * for it. Phones give a page the microphone only at a secure address, so this also
 * lets calls work against a test server on the same Wi-Fi.
 */
export function CallFrame({ call, video, start, onEnd, onMoved, onDenied }: FrameProps) {
  useKeepAwake(); // a phone that falls asleep would switch the camera off
  const view = useRef<WebView<object>>(null);
  const socket = useRef<WebSocket | null>(null);
  const [allowed, setAllowed] = useState(false);
  const [html, setHtml] = useState('');
  const [ready, setReady] = useState(false);
  const wanted = !!start;
  const denied = useRef(onDenied);
  useEffect(() => {
    denied.current = onDenied;
  });
  const run = (script: string) => view.current?.injectJavaScript(`${script};true;`);

  useEffect(() => {
    let open = true;
    const load = () =>
      fetch(`${API_URL}/call/${call}/?app=1`)
        .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
        .then((page) => open && setHtml(page))
        .catch(() => open && setTimeout(load, 1500));
    void load();
    return () => {
      open = false;
      const ws = socket.current;
      socket.current = null;
      ws?.close();
    };
  }, [call]);
  useEffect(() => {
    if (!wanted) return;
    // Asked through Expo's modules: inside Expo Go the answer to React Native's own question never comes back.
    void (async () => {
      const mic = await requestRecordingPermissionsAsync().catch(() => null);
      if (video) await requestCameraPermissionsAsync().catch(() => null); // without a camera the call goes on with voice
      if (mic?.granted) setAllowed(true);
      else denied.current();
    })();
  }, [wanted, video]);
  useEffect(() => {
    if (ready && allowed && start) run(`chalakStart(${toScript(start)})`);
  }, [ready, allowed, start]);

  function join(ticket: string) {
    const ws = new WebSocket(`${API_URL.replace(/^http/, 'ws')}/ws/call/${call}/?ticket=${encodeURIComponent(ticket)}`);
    socket.current = ws;
    ws.onopen = () => run('chalakOpen()');
    ws.onmessage = (e) => run(`chalakSignal(${toScript(JSON.parse(e.data))})`);
    ws.onclose = () => socket.current === ws && run('chalakLost()');
  }

  if (!html) return <View style={{ flex: 1 }} />;
  return (
    <WebView<object>
      ref={view} source={{ html, baseUrl: API_URL.replace(/^http:/, 'https:') }} originWhitelist={['*']} style={{ flex: 1, backgroundColor: '#0B0D0F' }} mixedContentMode="always" androidLayerType="hardware"
      allowsInlineMediaPlayback mediaPlaybackRequiresUserAction={false} mediaCapturePermissionGrantType="grant"
      onShouldStartLoadWithRequest={({ url }) => url === 'about:blank' || url.startsWith(API_URL.replace(/^http:/, 'https:'))}
      onMessage={(e) => {
        const m = JSON.parse(e.nativeEvent.data);
        if (m.call === 'ready') setReady(true);
        if (m.call === 'signal' && socket.current?.readyState === 1) socket.current.send(JSON.stringify(m.data));
        if (m.call === 'join') join(m.ticket);
        if (m.call === 'ticket') newTicket(call).then((ticket) => run(`chalakTicket(${toScript(ticket)})`)).catch(() => run('chalakLost()'));
        if (m.call === 'end') onEnd();
        if (m.call === 'moved') onMoved();
      }}
    />
  );
}
