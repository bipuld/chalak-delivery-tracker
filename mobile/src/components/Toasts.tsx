import { useEffect, useRef, useState } from 'react';
import { Animated, PanResponder, Platform, Pressable, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCall } from '@/lib/calls';
import { say } from '@/lib/chat';
import { useT } from '@/lib/i18n';
import { useColors } from '@/lib/theme';
import { dismiss, useToasts, type Toast } from '@/lib/toasts';
import { useWide } from '@/lib/wide';
import { Avatar, Icon, IconButton, Text, useFont, type IconName } from './ui';
import { Vehicle } from './Vehicle';

const SHOWN_MS = 6000;
const icons: Record<NonNullable<Toast['icon']>, IconName> = { message: 'message-text', package: 'package-variant-closed', phone: 'phone', shield: 'shield-account', cash: 'cash-multiple', road: 'steering' };

/** News at the top of the screen, above everything, also above a call. */
export function Toasts() {
  const wide = useWide();
  const { top, left, right } = useSafeAreaInsets();
  const list = useToasts((s) => s.list);
  return (
    <View
      pointerEvents="box-none" accessibilityLiveRegion="assertive"
      style={{ position: 'absolute', top: top + 8, right: 10 + right, left: wide ? undefined : 10 + left, width: wide ? 400 : undefined, gap: 8, zIndex: 80 }}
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
    const timer = setTimeout(() => dismiss(x.id), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [answering, x.id]);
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
  return (
    <Animated.View style={{ opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [-90, 0] }) }] }}>
      <Animated.View
        {...pan.panHandlers}
        style={{ transform: drag.getTranslateTransform(), backgroundColor: color.card, borderRadius: 28, borderWidth: 1, borderColor: color.line, padding: 12, gap: 10, boxShadow: '0 10px 32px rgba(0,0,0,0.28)' }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Pressable
            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }} accessibilityRole="button" disabled={!x.go}
            onPress={() => {
              dismiss(x.id);
              if (useCall.getState().inside) useCall.setState({ small: true });
              x.go?.();
            }}
          >
            <View>
              {x.icon && x.icon !== 'message' && !x.person ? (
                <View style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: color.lanePale }}><Icon name={icons[x.icon]} tint={color.text} /></View>
              ) : (
                <Avatar id={x.person} name={x.title} size={48} />
              )}
              {x.icon && !!(x.person || x.icon === 'message') && (
                <View style={{ position: 'absolute', right: -4, bottom: -3, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: color.lane, borderWidth: 2, borderColor: color.card }}>
                  <Icon name={icons[x.icon]} size={11} tint={color.onLane} />
                </View>
              )}
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text weight={700} numberOfLines={1} style={{ flexShrink: 1 }}>{x.title}</Text>
                <Text size="small" tint={color.soft}>{tr('chat.now')}</Text>
              </View>
              {!!x.body && <Text size="small" numberOfLines={2}>{x.body}</Text>}
            </View>
          </Pressable>
          {x.vehicle && <Vehicle kind={x.vehicle} width={wide ? 104 : 92} driving style={{ marginVertical: -12, marginRight: wide ? -4 : 0, marginLeft: -6 }} />}
          {x.chat && !answering && <IconButton filled icon="reply" label={tr('chat.reply')} onPress={() => setAnswering(true)} />}
          {!x.chat && (wide || !x.vehicle) && <IconButton icon="close" label={tr('chat.close')} tint={color.soft} onPress={() => dismiss(x.id)} />}
        </View>
        {answering && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TextInput
              autoFocus value={text} onChangeText={setText} onSubmitEditing={send} submitBehavior="submit" returnKeyType="send" maxLength={2000}
              placeholder={tr('chat.write')} accessibilityLabel={tr('chat.write')} placeholderTextColor={color.soft} keyboardAppearance={color.dark ? 'dark' : 'light'}
              style={{ flex: 1, height: 46, borderRadius: 23, backgroundColor: color.press, color: color.text, fontFamily: font(400), fontSize: 16, paddingHorizontal: 18, outlineWidth: 0 }}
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
