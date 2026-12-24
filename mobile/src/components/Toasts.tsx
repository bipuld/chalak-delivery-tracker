import { useEffect, useRef, useState } from 'react';
import { Animated, PanResponder, Platform, Pressable, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCall } from '@/lib/calls';
import { say } from '@/lib/chat';
import { useT } from '@/lib/i18n';
import { useColors } from '@/lib/theme';
import { dismiss, useToasts, type Toast } from '@/lib/toasts';
import { useWide } from '@/lib/wide';
import { lookOf } from '@/lib/notices';
import { NoticeFace } from './Notices';
import { Icon, IconButton, Text, useFont, type IconName } from './ui';
import { Vehicle } from './Vehicle';

const SHOWN_MS = 6500;

/** News at the top of the screen, above everything, also above a call. */
export function Toasts() {
  const wide = useWide();
  const { top, left, right } = useSafeAreaInsets();
  const list = useToasts((s) => s.list);
  return (
    <View
      pointerEvents="box-none" accessibilityLiveRegion="assertive"
      style={{ position: 'absolute', top: top + (wide ? 18 : 8), right: (wide ? 18 : 10) + right, left: wide ? undefined : 10 + left, width: wide ? 430 : undefined, gap: 10, zIndex: 80 }}
    >
      {list.map((x) => <Card key={x.id} x={x} />)}
    </View>
  );
}

function Card({ x }: { x: Toast }) {
  const tr = useT();
  const color = useColors();
  const font = useFont();
  const wide = useWide();
  const [answering, setAnswering] = useState(false);
  const [text, setText] = useState('');
  const [enter] = useState(() => new Animated.Value(0));
  const [drag] = useState(() => new Animated.ValueXY());
  const native = Platform.OS !== 'web';
  useEffect(() => {
    Animated.spring(enter, { toValue: 1, useNativeDriver: native, speed: 16, bounciness: 7 }).start();
  }, [enter, native]);
  useEffect(() => {
    if (answering) return; // it waits while someone writes
    const timer = setTimeout(() => dismiss(x.id), lookOf(x.kind).urgent ? 2 * SHOWN_MS : SHOWN_MS);
    return () => clearTimeout(timer);
  }, [answering, x.id, x.kind]);
  // Pushed up or to a side, it goes.
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 8 || g.dy < -8,
      onPanResponderMove: (_, g) => drag.setValue({ x: g.dx, y: Math.min(0, g.dy) }),
      onPanResponderRelease: (_, g) => {
        if (Math.abs(g.dx) > 90 || g.dy < -28) dismiss(x.id);
        else Animated.spring(drag, { toValue: { x: 0, y: 0 }, useNativeDriver: false }).start();
      },
    }),
  ).current;
  const send = () => {
    if (!text.trim() || !x.chat) return;
    void say(x.chat, text.trim());
    dismiss(x.id);
  };
  const look = lookOf(x.kind);
  const action = x.chat ? undefined : look.action;
  const go = () => {
    dismiss(x.id);
    if (useCall.getState().inside) useCall.setState({ small: true });
    x.go?.();
  };
  return (
    <Animated.View style={{ opacity: enter, transform: [{ translateX: wide ? enter.interpolate({ inputRange: [0, 1], outputRange: [120, 0] }) : 0 }, { translateY: wide ? 0 : enter.interpolate({ inputRange: [0, 1], outputRange: [-90, 0] }) }] }}>
      <Animated.View
        {...pan.panHandlers}
        style={{ transform: drag.getTranslateTransform(), backgroundColor: color.sign, borderRadius: 30, padding: 14, gap: 12, overflow: 'hidden', boxShadow: '0 14px 40px rgba(0,0,0,0.36)', borderWidth: color.dark ? 1 : 0, borderColor: color.signLine }}
      >
        {x.vehicle && <View aria-hidden style={{ position: 'absolute', right: -30, top: -26, width: 150, height: 150, borderRadius: 75, backgroundColor: color.lane }} />}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Pressable style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14 }} accessibilityRole="button" disabled={!x.go} onPress={go}>
            <NoticeFace kind={x.kind} person={x.person} name={x.title} size={54} edge={color.sign} />
            <View style={{ flex: 1, gap: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text weight={700} tint={color.onSign} numberOfLines={1} style={{ flexShrink: 1 }}>{x.title}</Text>
                {!x.vehicle && <Text size="small" tint={color.signSoft}>{tr('chat.now')}</Text>}
              </View>
              {!!x.body && <Text size="small" tint={color.signSoft} numberOfLines={3}>{x.body}</Text>}
            </View>
          </Pressable>
          {x.vehicle ? <Vehicle kind={x.vehicle} width={112} driving style={{ marginVertical: -14, marginRight: -4, marginLeft: -4 }} />
            : <IconButton icon="close" label={tr('chat.close')} tint={color.signSoft} onPress={() => dismiss(x.id)} />}
        </View>
        {!answering && (x.chat || (action && x.go)) && (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {x.chat ? <Pill main label={tr('chat.reply')} icon="reply" onPress={() => setAnswering(true)} /> : <Pill main label={tr(action!)} icon="arrow-right" onPress={go} />}
            {x.chat ? <Pill label={tr('notice.open')} onPress={go} /> : <Pill label={tr('update.later')} onPress={() => dismiss(x.id)} />}
          </View>
        )}
        {answering && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TextInput
              autoFocus value={text} onChangeText={setText} onSubmitEditing={send} submitBehavior="submit" returnKeyType="send" maxLength={2000}
              placeholder={tr('chat.write')} accessibilityLabel={tr('chat.write')} placeholderTextColor={color.signSoft} keyboardAppearance="dark"
              style={{ flex: 1, height: 46, borderRadius: 23, backgroundColor: color.signLine, color: color.onSign, fontFamily: font(400), fontSize: 16, paddingHorizontal: 18, outlineWidth: 0 }}
            />
            <Pressable onPress={send} disabled={!text.trim()} accessibilityRole="button" accessibilityLabel={tr('chat.send')} style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: color.lane, alignItems: 'center', justifyContent: 'center', opacity: text.trim() ? 1 : 0.4 }}>
              <Icon name="send" tint={color.onLane} />
            </Pressable>
          </View>
        )}
      </Animated.View>
    </Animated.View>
  );
}

function Pill({ label, icon, main = false, onPress }: { label: string; icon?: IconName; main?: boolean; onPress: () => void }) {
  const color = useColors();
  const front = main ? color.onLane : color.onSign;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ flex: 1, height: 42, borderRadius: 21, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center', backgroundColor: main ? color.lane : color.signLine, opacity: pressed ? 0.75 : 1 })}>
      {icon && <Icon name={icon} size={18} tint={front} />}
      <Text size="small" weight={700} tint={front} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}
