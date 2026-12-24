import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, BackHandler, PanResponder, Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { answer, decline, hangUp, moved, useCall } from '@/lib/calls';
import { useSession } from '@/lib/api';
import { API_URL } from '@/lib/config';
import { useT } from '@/lib/i18n';
import { usePerson } from '@/lib/queries';
import { tileOf, useColors } from '@/lib/theme';
import { toast } from '@/lib/toasts';
import { useWide } from '@/lib/wide';
import { CallFrame } from './CallFrame';
import { Avatar, Icon, Text, type IconName } from './ui';

/** Ringing and talking, on top of everything else. */
export function CallLayer() {
  const tr = useT();
  const color = useColors();
  const wide = useWide();
  const me = useSession((s) => s.user?.id);
  const { call, setup, inside, small } = useCall();
  const edge = useSafeAreaInsets();
  const other = usePerson(call?.person);
  const title = call?.group ? tr('call.group') : call?.name ?? '';
  const starter = usePerson(call?.caller);
  const { top, bottom } = edge;
  const start = useMemo(
    () =>
      call && setup
        ? {
            ...setup, name: title, photo: other?.photo ?? '', base: API_URL, top: wide ? 0 : top, bottom: wide ? 0 : bottom,
            text: {
              connecting: tr('call.connecting'), again: tr('call.again'), failed: tr('call.failed'), denied: tr('call.denied'),
              insecure: tr('call.insecure'), weak: tr('call.weak'), mic: tr('call.mic'), cam: tr('call.cam'), flip: tr('call.flip'), end: tr('call.end'), waiting: tr('call.waiting'), people: tr('call.people', { n: '{n}' }),
            },
          }
        : null,
    [call, setup, tr, title, other?.photo, wide, top, bottom],
  );
  // The phone's back button makes the call small instead of leaving the app.
  useEffect(() => {
    if (!inside || small || wide) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      useCall.setState({ small: true });
      return true;
    });
    return () => sub.remove();
  }, [inside, small, wide]);
  const [at] = useState(() => new Animated.ValueXY());
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) + Math.abs(g.dy) > 6,
      onPanResponderGrant: () => at.extractOffset(),
      onPanResponderMove: (_, g) => at.setValue({ x: g.dx, y: g.dy }),
      onPanResponderRelease: () => at.flattenOffset(),
    }),
  ).current;
  if (!call || !me) return null;
  const mine = call.caller === me;
  const talking = inside && !!start;
  const card = { borderRadius: 32, overflow: 'hidden' as const, boxShadow: '0 16px 48px rgba(0,0,0,0.45)' };
  const place = small && talking
    // Android draws no video inside rounded, clipped corners. There the window keeps its corners.
      ? { ...card, ...(Platform.OS === 'android' ? { borderRadius: 0, overflow: 'visible' as const, elevation: 12 } : { borderRadius: 24 }), ...(wide ? { right: 24, bottom: 24, width: 212, height: 290 } : { right: 14 + edge.right, top: top + 90, width: 132, height: 188 }), borderWidth: 2, borderColor: '#FFFFFF' }
    : wide
      ? talking ? { ...card, right: 24, bottom: 24, width: call.group ? 760 : 440, height: 620 } : { ...card, right: 24, top: 24, width: 400, height: 560 }
      : { inset: 0 };
  return (
    <Animated.View {...(small && talking ? pan.panHandlers : {})} style={[{ position: 'absolute', zIndex: 60, backgroundColor: '#0B0D0F' }, place, small && talking && { transform: at.getTranslateTransform() }]} accessibilityViewIsModal={!small}>
      {/* Loaded while it still rings, so the two are connected sooner after answering. */}
      <View pointerEvents={small ? 'none' : 'auto'} style={talking ? { flex: 1 } : { position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' }}>
        <CallFrame
          key={call.id} call={call.id} video={call.video} start={start} onEnd={() => void hangUp()} onMoved={moved}
          onDenied={() => {
            toast(tr('call.cannot'), tr('call.denied'));
            void hangUp();
          }}
        />
      </View>
      {talking && (small ? (
        <Pressable accessibilityRole="button" accessibilityLabel={tr('call.large')} onPress={() => useCall.setState({ small: false })} style={{ position: 'absolute', inset: 0, justifyContent: 'flex-end' }}>
          <Text size="small" weight={700} tint="#FFFFFF" numberOfLines={1} style={{ backgroundColor: '#00000088', paddingHorizontal: 10, paddingVertical: 4 }}>{title}</Text>
        </Pressable>
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel={tr('call.small')} onPress={() => useCall.setState({ small: true })} style={{ position: 'absolute', left: 20, bottom: bottom + 100, width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: '#00000077' }}>
          <Icon name="arrow-collapse" tint="#FFFFFF" />
        </Pressable>
      ))}
      {!talking && (
        <LinearGradient colors={[tileOf(title, color), '#2A3038', '#0B0D0F']} locations={[0, 0.5, 0.9]} style={{ flex: 1, alignItems: 'center', paddingHorizontal: 24, paddingTop: (wide ? 40 : 64) + (wide ? 0 : top), paddingBottom: 34 + (wide ? 0 : bottom) }}>
          <Rings still={mine && !call.group}>
            <Avatar id={call.group ? call.caller : call.person} name={title} size={wide ? 120 : 148} />
          </Rings>
          <Text weight={800} tint="#FFFFFF" style={{ fontSize: 34, lineHeight: 44, textAlign: 'center', marginTop: 28 }}>{title}</Text>
          <Text weight={600} tint="#FFFFFFCC" style={{ textAlign: 'center' }}>
            {inside ? tr('call.connecting') : mine ? tr('call.calling') : tr('call.incoming', { kind: tr(call.video ? 'call.video' : 'call.voice') })}{call.group && !mine && starter ? `, ${starter.name}` : ''}
          </Text>
          {call.group && <Text tint="#FFFFFFCC">{tr('call.inside', { n: call.members.length })}</Text>}
          <View style={{ flex: 1 }} />
          <Text size="small" tint="#FFFFFFA6" style={{ textAlign: 'center', marginBottom: 26 }}>{tr('call.private')}</Text>
          <View style={{ flexDirection: 'row', justifyContent: 'space-around', width: '100%', maxWidth: 360 }}>
            {mine || inside ? (
              <Round icon="phone-hangup" back="#D5312B" label={tr('call.cancel')} onPress={() => void hangUp()} />
            ) : (
              <>
                <Round icon="phone-hangup" back="#D5312B" label={tr('call.decline')} onPress={() => void decline()} />
                <Round icon={call.video ? 'video' : 'phone'} back="#1FA85C" label={tr('call.answer')} beat onPress={() => void answer()} />
              </>
            )}
          </View>
        </LinearGradient>
      )}
    </Animated.View>
  );
}

const useBeat = (ms: number) => {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: ms, useNativeDriver: Platform.OS !== 'web' }));
    loop.start();
    return () => loop.stop();
  }, [v, ms]);
  return v;
};

/** Soft waves around the photo while it rings. */
function Rings({ children, still }: { children: ReactNode; still: boolean }) {
  const beat = useBeat(2200);
  return (
    <View style={{ borderRadius: 100, borderWidth: 4, borderColor: '#FFFFFF' }}>
      {!still && [0, 0.5].map((from) => {
        const p = Animated.modulo(Animated.add(beat, from), 1);
        return <Animated.View key={from} pointerEvents="none" style={{ position: 'absolute', inset: -4, borderRadius: 100, borderWidth: 3, borderColor: '#FFFFFF', opacity: p.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }), transform: [{ scale: p.interpolate({ inputRange: [0, 1], outputRange: [1, 1.7] }) }] }} />;
      })}
      {children}
    </View>
  );
}

function Round({ icon, back, label, beat, onPress }: { icon: IconName; back: string; label: string; beat?: boolean; onPress: () => void }) {
  const v = useBeat(1100);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => ({ alignItems: 'center', gap: 8, opacity: pressed ? 0.7 : 1 })}>
      <Animated.View style={{ width: 74, height: 74, borderRadius: 37, alignItems: 'center', justifyContent: 'center', backgroundColor: back, transform: [{ translateY: beat ? v.interpolate({ inputRange: [0, 0.25, 0.5, 1], outputRange: [0, -7, 0, 0] }) : 0 }] }}>
        <Icon name={icon} size={34} tint="#FFFFFF" />
      </Animated.View>
      <Text weight={600} tint="#FFFFFF">{label}</Text>
    </Pressable>
  );
}
