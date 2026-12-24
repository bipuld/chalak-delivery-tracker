import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Image, Platform, View, type ViewStyle } from 'react-native';

import type { VehicleKind } from '@/lib/types';

// Our own 3D models, made by scripts/vehicles.
const pictures: Record<VehicleKind, number> = {
  bike: require('../../assets/vehicles/bike.webp'), scooter: require('../../assets/vehicles/scooter.webp'), cycle: require('../../assets/vehicles/cycle.webp'),
  car: require('../../assets/vehicles/car.webp'), auto: require('../../assets/vehicles/auto.webp'), van: require('../../assets/vehicles/van.webp'),
  pickup: require('../../assets/vehicles/pickup.webp'), truck: require('../../assets/vehicles/truck.webp'),
};

/** A vehicle in 3D. While `driving` it rocks a little and the road runs under it. */
export function Vehicle({ kind, width = 160, driving = false, faded = false, style }: { kind: VehicleKind; width?: number; driving?: boolean; faded?: boolean; style?: ViewStyle }) {
  const [go] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!driving) return go.setValue(0);
    const loop = Animated.loop(Animated.timing(go, { toValue: 1, duration: 900, useNativeDriver: Platform.OS !== 'web' }));
    let gone = false;
    void AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then((still) => { if (!still && !gone) loop.start(); });
    return () => { gone = true; loop.stop(); };
  }, [driving, go]);
  const rock = go.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [0, -width * 0.008, 0, -width * 0.012, 0] });
  return (
    <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none" style={{ width, height: width * 0.6875, opacity: faded ? 0.45 : 1, ...style }}>
      <Animated.View style={{ flex: 1, transform: [{ translateY: rock }] }}>
        <Image source={pictures[kind] ?? pictures.van} resizeMode="contain" style={{ width: '100%', height: '100%' }} />
      </Animated.View>
    </View>
  );
}
