import * as Haptics from 'expo-haptics';
import { useRef, useState } from 'react';
import { Animated, PanResponder, Platform, Pressable, View } from 'react-native';

import { useColors } from '@/lib/theme';
import { Icon, Text, type IconName } from './ui';

const SIZE = 64;
const KNOB = 54;

/** Slid, not tapped, so a phone in a pocket never starts or ends a drive. A keyboard or screen reader can press it. */
export function Slide({ label, icon, onDone, look = 'lane' }: { label: string; icon: IconName; onDone: () => void; look?: 'lane' | 'main' }) {
  const color = useColors();
  const [x] = useState(() => new Animated.Value(0));
  const far = useRef(200);
  const done = useRef(onDone);
  done.current = onDone;
  const back = look === 'lane' ? color.lane : color.main;
  const front = look === 'lane' ? color.onLane : color.onMain;

  const finish = () => {
    if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    Animated.timing(x, { toValue: far.current, duration: 120, useNativeDriver: false }).start(() => {
      done.current();
      setTimeout(() => x.setValue(0), 500);
    });
  };
  const home = () => Animated.spring(x, { toValue: 0, useNativeDriver: false, bounciness: 8 }).start();
  /** A tap shows how it works. */
  const hint = () => Animated.sequence([Animated.timing(x, { toValue: 46, duration: 170, useNativeDriver: false }), Animated.spring(x, { toValue: 0, useNativeDriver: false, bounciness: 12 })]).start();
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 4 && Math.abs(g.dx) > Math.abs(g.dy),
      onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 4 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => x.setValue(Math.max(0, Math.min(far.current, g.dx))),
      onPanResponderRelease: (_, g) => (g.dx > far.current * 0.72 ? finish() : home()),
      onPanResponderTerminate: home,
    }),
  ).current;
  return (
    <View {...pan.panHandlers} onLayout={(e) => { far.current = e.nativeEvent.layout.width - KNOB - 10; }} style={{ height: SIZE, borderRadius: SIZE / 2, backgroundColor: back, justifyContent: 'center', overflow: 'hidden', ...(Platform.OS === 'web' ? ({ touchAction: 'pan-y', userSelect: 'none', cursor: 'grab' } as object) : null) }}>
      <Pressable
        accessibilityRole="button" accessibilityLabel={label} accessibilityActions={[{ name: 'activate' }]} onAccessibilityAction={finish}
        onPress={(e) => ((e.nativeEvent as unknown as { detail?: number }).detail === 0 ? finish() : hint())} style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', paddingLeft: KNOB }}
      >
        <Animated.View style={{ opacity: x.interpolate({ inputRange: [0, 130], outputRange: [1, 0], extrapolate: 'clamp' }) }}>
          <Text weight={700} tint={front} style={{ fontSize: 17 }}>{label}</Text>
        </Animated.View>
      </Pressable>
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 5, width: KNOB, height: KNOB, borderRadius: KNOB / 2, backgroundColor: look === 'lane' ? '#FFFFFF' : color.lane, alignItems: 'center', justifyContent: 'center', transform: [{ translateX: x }] }}>
        <Icon name={icon} size={26} tint="#14171A" />
      </Animated.View>
    </View>
  );
}
