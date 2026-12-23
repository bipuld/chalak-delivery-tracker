import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Linking, Modal, Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fileLink, useMedia, useProgress } from '@/lib/chat';
import { digits, useT } from '@/lib/i18n';
import type { ChatMessage } from '@/lib/types';
import { Icon, IconButton, Text } from './ui';

const WIDTH = 250;

/** The photo or video inside a message. Tapping opens it large. */
export function Media({ m, tint }: { m: ChatMessage; tint: string }) {
  return m.media === 'file' ? <File m={m} tint={tint} /> : <Picture m={m} />;
}

function File({ m, tint }: { m: ChatMessage; tint: string }) {
  const tr = useT();
  const part = useProgress((s) => s[m.client_id] ?? 0);
  const [problem, setProblem] = useState(false);
  const size = m.media_size > 999999 ? `${(m.media_size / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(m.media_size / 1000))} kB`;
  const save = () => fileLink(m).then((url) => Linking.openURL(url)).catch(() => setProblem(true));
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={`${tr('chat.save')} ${m.media_name}`} disabled={!m.id} onPress={() => void save()}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, width: WIDTH, maxWidth: '100%', padding: 10 }}
    >
      <Icon name={m.id ? 'file-download-outline' : 'file-document-outline'} size={34} tint={tint} />
      <View style={{ flex: 1 }}>
        <Text weight={600} tint={tint} numberOfLines={2}>{m.media_name || tr('chat.file')}</Text>
        <Text size="small" tint={tint}>{problem ? tr('chat.gone') : m.local === 'sending' ? digits(`${Math.round(part * 100)}%`) : digits(size)}</Text>
      </View>
    </Pressable>
  );
}

function Picture({ m }: { m: ChatMessage }) {
  const part = useProgress((s) => s[m.client_id] ?? 0);
  const tr = useT();
  const q = useMedia(m);
  const [large, setLarge] = useState(false);
  const source = m.uri ?? q.data;
  const ratio = m.media_width && m.media_height ? Math.min(1.8, Math.max(0.7, m.media_width / m.media_height)) : m.media === 'video' ? 1.6 : 1;
  const time = `${Math.floor(m.media_seconds / 60)}:${String(m.media_seconds % 60).padStart(2, '0')}`;
  return (
    <>
      <Pressable
        accessibilityRole="imagebutton" accessibilityLabel={tr(m.media === 'video' ? 'chat.video' : 'chat.photo')} disabled={!source || m.local === 'failed'}
        onPress={() => setLarge(true)}
        style={{ width: WIDTH, maxWidth: '100%', aspectRatio: ratio, borderRadius: 14, overflow: 'hidden', backgroundColor: '#0D1512', alignItems: 'center', justifyContent: 'center' }}
      >
        {!source && !q.error && <ActivityIndicator color="#FFFFFF" />}
        {!source && !!q.error && <Text size="small" tint="#FFFFFF">{tr('chat.gone')}</Text>}
        {!!source && m.media === 'photo' && <Image source={{ uri: source }} resizeMode="cover" style={{ position: 'absolute', inset: 0 }} />}
        {!!source && m.media === 'video' && (
          <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: '#FFC20E', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="play" size={36} tint="#1B1700" />
          </View>
        )}
        {m.media === 'video' && m.media_seconds > 0 && (
          <View style={{ position: 'absolute', right: 8, bottom: 8, backgroundColor: '#000000AA', borderRadius: 8, paddingHorizontal: 7 }}>
            <Text size="small" weight={600} tint="#FFFFFF">{digits(time)}</Text>
          </View>
        )}
        {m.local === 'sending' && (
          <View style={{ position: 'absolute', inset: 0, backgroundColor: '#00000066', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <ActivityIndicator color="#FFFFFF" size="large" />
            <Text weight={700} tint="#FFFFFF">{digits(`${Math.round(part * 100)}%`)}</Text>
          </View>
        )}
      </Pressable>
      {large && !!source && <Viewer m={m} source={source} onClose={() => setLarge(false)} />}
    </>
  );
}

function Viewer({ m, source, onClose }: { m: ChatMessage; source: string; onClose: () => void }) {
  const tr = useT();
  const { top, bottom } = useSafeAreaInsets();
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: '#000000', paddingTop: top, paddingBottom: bottom }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 18 }}>
          <Text weight={700} tint="#FFFFFF" style={{ flex: 1 }} numberOfLines={1}>{m.sender_name}</Text>
          <IconButton icon="close" label={tr('chat.close')} tint="#FFFFFF" onPress={onClose} />
        </View>
        {m.media === 'photo' ? (
          <Image source={{ uri: source }} resizeMode="contain" accessibilityLabel={m.text || tr('chat.photo')} style={{ flex: 1 }} />
        ) : (
          <Player source={source} />
        )}
        {!!m.text && <Text tint="#FFFFFF" style={{ padding: 18, textAlign: 'center' }}>{m.text}</Text>}
      </View>
    </Modal>
  );
}

function Player({ source }: { source: string }) {
  const player = useVideoPlayer(source);
  // A moment later: a browser ignores a player that is not on the page yet.
  useEffect(() => {
    const timer = setTimeout(() => player.play(), 200);
    return () => clearTimeout(timer);
  }, [player]);
  return <VideoView player={player} contentFit="contain" nativeControls style={{ flex: 1, ...(Platform.OS === 'web' && { width: '100%', minHeight: 0 }) }} />;
}
