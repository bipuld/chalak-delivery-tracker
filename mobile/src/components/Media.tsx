import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Modal, Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useMedia } from '@/lib/chat';
import { digits, useT } from '@/lib/i18n';
import type { ChatMessage } from '@/lib/types';
import { Icon, IconButton, Text } from './ui';

const WIDTH = 250;

/** The photo or video inside a message. Tapping opens it large. */
export function Media({ m }: { m: ChatMessage }) {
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
          <View style={{ position: 'absolute', inset: 0, backgroundColor: '#00000066', alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color="#FFFFFF" size="large" /></View>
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
