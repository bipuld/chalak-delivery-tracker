import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Linking, Modal, Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fileLink, react, useMedia, useProgress } from '@/lib/chat';
import { digits, useT } from '@/lib/i18n';
import type { ChatMessage } from '@/lib/types';
import { ReactionBar, ReactionNames } from './Reactions';
import { Icon, IconButton, Text } from './ui';

const WIDTH = 250;

/** The photo or video inside a message. Tapping opens it large. */
export function Media({ m, tint, onHold }: { m: ChatMessage; tint: string; onHold?: () => void }) {
  return m.media === 'file' ? <File m={m} tint={tint} onHold={onHold} /> : <Picture m={m} onHold={onHold} />;
}

function File({ m, tint, onHold }: { m: ChatMessage; tint: string; onHold?: () => void }) {
  const tr = useT();
  const part = useProgress((s) => s[m.client_id] ?? 0);
  const [problem, setProblem] = useState(false);
  const size = m.media_size > 999999 ? `${(m.media_size / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(m.media_size / 1000))} kB`;
  const save = () => fileLink(m).then((url) => Linking.openURL(url)).catch(() => setProblem(true));
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={`${tr('chat.save')} ${m.media_name}`} disabled={!m.id} onPress={() => void save()} onLongPress={onHold}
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

function Picture({ m, onHold }: { m: ChatMessage; onHold?: () => void }) {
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
        onPress={() => setLarge(true)} onLongPress={onHold} delayLongPress={280}
        style={{ width: WIDTH, maxWidth: '100%', aspectRatio: ratio, borderRadius: 14, overflow: 'hidden', backgroundColor: '#0D1512', alignItems: 'center', justifyContent: 'center' }}
      >
        {!source && !q.error && <ActivityIndicator color="#FFFFFF" />}
        {!source && !!q.error && <Text size="small" tint="#FFFFFF">{tr('chat.gone')}</Text>}
        {!!source && m.media === 'photo' && <Image source={{ uri: source }} resizeMode="cover" style={{ position: 'absolute', inset: 0 }} />}
        {!!source && m.media === 'video' && (
          <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: '#FF7A2F', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="play" size={36} tint="#1B0E05" />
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

/** A small square for lists of what was shared. */
export function Thumb({ m, size }: { m: ChatMessage; size: number }) {
  const tr = useT();
  const q = useMedia(m);
  const [large, setLarge] = useState(false);
  return (
    <>
      <Pressable accessibilityRole="imagebutton" accessibilityLabel={tr(m.media === 'video' ? 'chat.video' : 'chat.photo')} disabled={!q.data} onPress={() => setLarge(true)} style={({ pressed }) => ({ width: size, height: size, borderRadius: 18, overflow: 'hidden', backgroundColor: '#22272B', alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.8 : 1 })}>
        {!!q.data && m.media === 'photo' && <Image source={{ uri: q.data }} resizeMode="cover" style={{ position: 'absolute', inset: 0 }} />}
        {m.media === 'video' && <Icon name="play-circle" size={32} tint="#FF7A2F" />}
      </Pressable>
      {large && !!q.data && <Viewer m={m} source={q.data} onClose={() => setLarge(false)} />}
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
        {m.id > 0 && (
          <View style={{ padding: 14, gap: 10 }}>
            <ReactionNames list={m.reactions ?? []} tint="#FFFFFF" />
            <ReactionBar list={m.reactions ?? []} onReact={(sign) => void react(m, sign)} />
          </View>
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
