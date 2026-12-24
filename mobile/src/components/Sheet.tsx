import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, PanResponder, Platform, ScrollView, View } from 'react-native';

import { useT } from '@/lib/i18n';
import { useColors } from '@/lib/theme';
import { useWide } from '@/lib/wide';

/**
 * A panel over a map that is pulled up and down by its top. `peek` is how much shows when it is down,
 * measured from the content of `head`. It tells the map how much it covers.
 */
export function Sheet({ head, children, height, top = 90, onCover }: { head: ReactNode; children?: ReactNode; height: number; top?: number; onCover?: (points: number) => void }) {
  const color = useColors();
  const tr = useT();
  const wide = useWide();
  const [peek, setPeek] = useState(260);
  const most = Math.max(height - top, 200);
  const low = Math.min(peek, most);
  const [up, setUp] = useState(wide);
  const [y] = useState(() => new Animated.Value(wide ? 0 : most - low));
  const at = useRef(wide ? 0 : most - low);
  const limits = useRef({ most, low });
  limits.current = { most, low };
  const go = useRef((open: boolean) => {
    const to = open ? 0 : limits.current.most - limits.current.low;
    at.current = to;
    setUp(open);
    Animated.spring(y, { toValue: to, useNativeDriver: false, bounciness: 3, speed: 14 }).start();
  }).current;
  useEffect(() => {
    go(up);
    onCover?.(low);
  }, [most, low]);
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx) * 1.2,
      onPanResponderMove: (_, g) => y.setValue(Math.max(0, Math.min(limits.current.most - 120, at.current + g.dy))),
      onPanResponderRelease: (_, g) => go(g.vy < -0.4 ? true : g.vy > 0.4 ? false : at.current + g.dy < (limits.current.most - limits.current.low) / 2),
      onPanResponderTerminate: () => go(at.current === 0),
    }),
  ).current;
  return (
    <Animated.View style={{ position: 'absolute', left: wide ? 20 : 0, right: wide ? undefined : 0, width: wide ? 440 : undefined, bottom: 0, height: most, transform: [{ translateY: y }], backgroundColor: color.page, borderTopLeftRadius: 32, borderTopRightRadius: 32, boxShadow: '0 -8px 30px rgba(0,0,0,0.16)' }}>
      <View {...pan.panHandlers} onLayout={(e) => setPeek(Math.round(e.nativeEvent.layout.height))} style={Platform.OS === 'web' ? ({ touchAction: 'none' } as object) : undefined}>
        <View
          accessible accessibilityRole="button" accessibilityLabel={tr(up ? 'sheet.less' : 'sheet.more')} onAccessibilityTap={() => go(!up)} {...(Platform.OS === 'web' ? ({ onClick: () => go(!up), tabIndex: 0, onKeyDown: (e: { key: string }) => e.key === 'Enter' && go(!up) } as object) : null)}
          style={{ height: 26, alignItems: 'center', justifyContent: 'center' }}
        >
          <View style={{ width: 44, height: 5, borderRadius: 3, backgroundColor: color.edge }} />
        </View>
        {head}
      </View>
      {!!children && (
        <ScrollView scrollEnabled={up} showsVerticalScrollIndicator={false} aria-hidden={!up} importantForAccessibility={up ? 'auto' : 'no-hide-descendants'} contentContainerStyle={{ paddingBottom: 30, gap: 18 }} style={{ flex: 1 }}>
          {children}
        </ScrollView>
      )}
    </Animated.View>
  );
}
