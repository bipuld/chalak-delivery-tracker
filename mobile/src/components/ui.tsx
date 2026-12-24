import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import {
  AccessibilityInfo, ActivityIndicator, Alert, Animated, Image, Platform, Pressable, Switch, Text as RNText, TextInput, View,
  type TextInputProps, type TextProps, type ViewStyle,
} from 'react-native';

import { ApiError } from '@/lib/api';
import { digits, t, useLang, useT, type Key } from '@/lib/i18n';
import { API_URL } from '@/lib/config';
import { usePerson } from '@/lib/queries';
import { useRegion } from '@/lib/region';
import { tileOf, useColors, type Colors } from '@/lib/theme';
import type { Status, VehicleKind } from '@/lib/types';

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

const sizes = {
  title: { fontSize: 28, lineHeight: 36, letterSpacing: -0.5 }, big: { fontSize: 19, lineHeight: 26, letterSpacing: -0.2 },
  body: { fontSize: 16, lineHeight: 23 }, small: { fontSize: 14, lineHeight: 20 },
};
type Weight = 400 | 600 | 700 | 800;

/** Onest has no Nepali letters, so Nepali uses Mukta. */
export function useFont() {
  const lang = useLang((s) => s.lang);
  return (weight: Weight) => (lang === 'ne' ? `Mukta${weight === 800 ? 700 : weight}` : `Onest${weight}`);
}

export function Text({
  size = 'body', weight = 400, tint, style, ...rest
}: TextProps & { size?: keyof typeof sizes; weight?: Weight; tint?: string }) {
  const color = useColors();
  const font = useFont();
  return <RNText {...rest} style={[sizes[size], { fontFamily: font(weight), color: tint ?? color.text }, style]} />;
}

export function Icon({ name, size = 22, tint }: { name: IconName; size?: number; tint?: string }) {
  const color = useColors();
  return <MaterialCommunityIcons name={name} size={size} color={tint ?? color.text} aria-hidden accessibilityElementsHidden importantForAccessibility="no" />;
}

export function Button({
  label, onPress, kind = 'main', icon, busy = false, disabled = false, style, accessibilityLabel, selected, light = false,
}: {
  accessibilityLabel?: string; selected?: boolean; light?: boolean;
  label: string; onPress: () => void; kind?: 'main' | 'lane' | 'plain' | 'danger';
  icon?: IconName; busy?: boolean; disabled?: boolean; style?: ViewStyle;
}) {
  const color = useColors();
  const look = {
    main: { back: color.main, front: color.onMain },
    lane: { back: color.lane, front: color.onLane },
    plain: { back: color.press, front: color.text },
    danger: { back: color.redPale, front: color.red },
  }[kind];
  if (light) look.front = '#FFFFFF';
  const off = busy || disabled;
  return (
    <Pressable
      onPress={onPress} disabled={off} accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled: off, busy, selected }}
      style={({ pressed }) => [
        {
          minHeight: 54, borderRadius: 27, backgroundColor: look.back, paddingHorizontal: 22, paddingVertical: 9,
          transform: [{ scale: pressed ? 0.97 : 1 }], flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
          opacity: off ? 0.45 : pressed ? 0.85 : 1,
        },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={look.front} /> : icon && <Icon name={icon} tint={look.front} />}
      {!!label && <Text weight={700} tint={look.front} style={{ flexShrink: 1, textAlign: 'center' }}>{label}</Text>}
    </Pressable>
  );
}

export function IconButton({
  icon, label, onPress, badge = 0, tint, filled = false,
}: { icon: IconName; label: string; onPress: () => void; badge?: number; tint?: string; filled?: boolean }) {
  const color = useColors();
  return (
    <Pressable
      onPress={onPress} accessibilityRole="button"
      accessibilityLabel={badge ? `${label} (${badge})` : label}
      style={({ pressed }) => ({
        width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22,
        backgroundColor: filled ? color.press : undefined, opacity: pressed ? 0.6 : 1, transform: [{ scale: pressed ? 0.92 : 1 }],
      })}
    >
      <Icon name={icon} size={24} tint={tint ?? color.text} />
      {badge > 0 && <Count n={badge} style={{ position: 'absolute', top: 3, right: 1 }} />}
    </Pressable>
  );
}

/** A number on a red dot. */
export function Count({ n, style }: { n: number; style?: ViewStyle }) {
  const color = useColors();
  if (n < 1) return null;
  return (
    <View style={[{ minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: color.dark ? '#D5312B' : color.red, alignItems: 'center', justifyContent: 'center' }, style]}>
      <Text weight={700} tint="#FFFFFF" style={{ fontSize: 12, lineHeight: 16 }}>{digits(n > 99 ? '99+' : String(n))}</Text>
    </View>
  );
}

/** The person's photo, or their first letter. With an `id` it follows every change at once. */
export function Avatar({ id, name, size = 44, on }: { id?: number | null; name: string; size?: number; on?: boolean }) {
  const color = useColors();
  const photo = usePerson(id)?.photo;
  const [broken, setBroken] = useState('');
  return (
    <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: tileOf(name, color), alignItems: 'center', justifyContent: 'center' }}>
      <Text weight={700} tint={color.onTile} style={{ fontSize: size * 0.4, lineHeight: size * 0.56 }}>{[...name][0]}</Text>
      {!!photo && broken !== photo && <Image source={{ uri: API_URL + photo }} onError={() => setBroken(photo)} style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2 }} />}
      {on && <View style={{ position: 'absolute', right: 0, bottom: 0, width: size * 0.3, height: size * 0.3, borderRadius: size, backgroundColor: color.online, borderWidth: 2, borderColor: color.card }} />}
    </View>
  );
}

/**
 * The box is drawn around the input, not by it: browser extensions and password managers rewrite the
 * looks of an input, and the field has to stay a field.
 */
export function Field({ label, bare, hint, error, end, style, ...rest }: TextInputProps & { label: string; bare?: boolean; hint?: string; error?: string; end?: ReactNode }) {
  const color = useColors();
  const font = useFont();
  const [focused, setFocused] = useState(false);
  const tall = rest.multiline ? 90 : 50;
  return (
    <View style={{ gap: 5 }}>
      {!bare && <Text size="small" weight={600}>{label}</Text>}
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: tall + 4, borderWidth: 2, borderRadius: 18, overflow: 'hidden', backgroundColor: color.card, borderColor: error ? color.red : focused ? color.main : color.line }}>
        <TextInput
          accessibilityLabel={label} placeholderTextColor={color.soft} keyboardAppearance={color.dark ? 'dark' : 'light'} {...rest}
          {...(Platform.OS === 'web' ? ({ dataSet: { field: rest.multiline ? 'many' : 'one' } } as object) : null)}
          onFocus={(e) => {
            setFocused(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            rest.onBlur?.(e);
          }}
          style={[
            { flex: 1, minWidth: 0, minHeight: tall, alignSelf: 'stretch', paddingHorizontal: 17, color: color.text, fontFamily: font(400), fontSize: 17 },
            rest.multiline && { paddingTop: 13, textAlignVertical: 'top' as const },
            { outlineWidth: 0 }, style,
          ]}
        />
        {end}
      </View>
      {(error || hint) && <Text size="small" tint={error ? color.red : color.soft}>{error || hint}</Text>}
    </View>
  );
}

export function PasswordField(props: TextInputProps & { label: string; hint?: string; error?: string }) {
  const tr = useT();
  const [shown, setShown] = useState(false);
  return (
    <Field
      {...props} secureTextEntry={!shown} autoCapitalize="none" autoCorrect={false}
      end={<IconButton icon={shown ? 'eye-off-outline' : 'eye-outline'} label={tr(shown ? 'login.hide' : 'login.show')} onPress={() => setShown(!shown)} />}
    />
  );
}

export function UrgentTag() {
  const color = useColors();
  const tr = useT();
  return (
    <View style={{ backgroundColor: color.dark ? '#D5312B' : color.red, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 1 }}>
      <Text size="small" weight={700} tint="#FFFFFF">{tr('delivery.urgent')}</Text>
    </View>
  );
}

export function Stars({ n }: { n: number }) {
  const color = useColors();
  const tr = useT();
  return (
    <View style={{ flexDirection: 'row' }} accessible accessibilityLabel={tr('delivery.stars', { n })}>
      {[1, 2, 3, 4, 5].map((i) => <Icon key={i} name={i <= Math.round(n) ? 'star' : 'star-outline'} size={20} tint={color.dark ? color.lane : '#B97F00'} />)}
    </View>
  );
}

export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  const color = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 }}>
      <Text style={{ flex: 1 }}>{label}</Text>
      <Switch
        value={value} onValueChange={onChange} accessibilityLabel={label}
        trackColor={{ true: color.main, false: color.edge }} thumbColor="#FFFFFF" {...({ activeThumbColor: '#FFFFFF' } as object)}
      />
    </View>
  );
}

export function Choice<T extends string | number | null>({
  options, value, onChange, inset,
}: { inset?: boolean; options: { value: T; label: string; icon?: IconName }[]; value: T; onChange: (v: T) => void }) {
  const color = useColors();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={String(o.value)} onPress={() => onChange(o.value)}
            accessibilityRole="radio" accessibilityState={{ checked: on }}
            style={{
              minHeight: 44, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, borderRadius: 22, backgroundColor: on ? color.main : inset ? color.press : color.card,
            }}
          >
            {o.icon && <Icon name={o.icon} tint={on ? color.onMain : color.text} />}
            <Text weight={600} tint={on ? color.onMain : color.text}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const statusLook: Record<Status, { icon: IconName; tint: 'soft' | 'blue' | 'amber' | 'green' | 'red'; back: 'press' | 'bluePale' | 'amberPale' | 'greenPale' | 'redPale' }> = {
  pending: { icon: 'account-question-outline', tint: 'soft', back: 'press' },
  assigned: { icon: 'account-check-outline', tint: 'blue', back: 'bluePale' },
  on_the_way: { icon: 'truck-fast-outline', tint: 'amber', back: 'amberPale' },
  delivered: { icon: 'check-circle-outline', tint: 'green', back: 'greenPale' },
  failed: { icon: 'alert-circle-outline', tint: 'red', back: 'redPale' },
  cancelled: { icon: 'cancel', tint: 'soft', back: 'press' },
};
export function StatusTag({ status }: { status: Status }) {
  const tr = useT();
  const color = useColors();
  const { icon, tint, back } = statusLook[status];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: color[back], borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start' }}>
      <Icon name={icon} size={16} tint={color[tint]} />
      <Text size="small" weight={700} tint={color[tint]}>{tr(`status.${status}`)}</Text>
    </View>
  );
}

export const vehicleIcon: Record<VehicleKind, IconName> = {
  bike: 'motorbike', scooter: 'moped', cycle: 'bicycle', car: 'car-side', auto: 'rickshaw', van: 'van-utility', pickup: 'car-pickup', truck: 'truck',
};
/** Drawn like the plate on the vehicle. In Nepal red for private cars and two-wheelers, black for goods vehicles. */
export function Plate({ plate, kind }: { plate: string; kind?: VehicleKind }) {
  const us = useRegion().code === 'US';
  if (us)
    return (
      <View style={{ borderRadius: 6, borderWidth: 1.5, borderColor: '#1F3A6E', paddingHorizontal: 8, alignSelf: 'flex-start', backgroundColor: '#F8FAFD' }}>
        <Text size="small" weight={800} tint="#1F3A6E" style={{ letterSpacing: 1 }}>{plate}</Text>
      </View>
    );
  const two = kind === 'bike' || kind === 'scooter' || kind === 'car' || kind === 'cycle';
  return (
    <View style={{ borderRadius: 5, borderWidth: 1.5, borderColor: '#FFFFFF', paddingHorizontal: 7, alignSelf: 'flex-start', outlineWidth: 1, outlineColor: '#111111', outlineStyle: 'solid', backgroundColor: two ? '#B3202A' : '#111111' }}>
      <Text size="small" weight={700} tint="#FFFFFF" style={{ letterSpacing: 0.5 }}>{plate}</Text>
    </View>
  );
}

export function Notice({ text, tone = 'info', action }: { text: string; tone?: 'info' | 'bad'; action?: { label: string; onPress: () => void } }) {
  const color = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 20, padding: 15, backgroundColor: tone === 'bad' ? color.redPale : color.lanePale }} accessibilityLiveRegion="polite">
      <Icon name={tone === 'bad' ? 'alert-circle-outline' : 'information-outline'} size={20} tint={tone === 'bad' ? color.red : color.text} />
      <Text size="small" style={{ flex: 1 }}>{text}</Text>
      {action && (
        <Pressable onPress={action.onPress} accessibilityRole="button" hitSlop={12}>
          <Text size="small" weight={700} style={{ textDecorationLine: 'underline' }}>{action.label}</Text>
        </Pressable>
      )}
    </View>
  );
}

/** A quiet grey shape where something will appear. */
export function Skeleton({ style }: { style?: ViewStyle }) {
  const color = useColors();
  const [fade] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const step = (toValue: number) => Animated.timing(fade, { toValue, duration: 700, useNativeDriver: Platform.OS !== 'web' });
    const loop = Animated.loop(Animated.sequence([step(0.45), step(1)]));
    let gone = false;
    // Stays still for people who asked their phone for less movement.
    void AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then((still) => { if (!still && !gone) loop.start(); });
    return () => { gone = true; loop.stop(); };
  }, [fade]);
  return <Animated.View style={[{ backgroundColor: color.press, borderRadius: 12, height: 16, opacity: fade }, style]} />;
}
export function SkeletonRows({ n = 4 }: { n?: number }) {
  const tr = useT();
  return (
    <View accessible accessibilityLabel={tr('common.loading')} style={{ padding: 16, gap: 20, alignSelf: 'stretch' }}>
      {Array.from({ length: n }, (_, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Skeleton style={{ width: 46, height: 46, borderRadius: 23 }} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton style={{ width: `${62 - i * 7}%` }} />
            <Skeleton style={{ width: `${88 - i * 9}%`, height: 12 }} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** What a list or screen shows while it has nothing to show. */
export function Blank({ loading, error, onRetry, text }: { loading: boolean; error?: unknown; onRetry?: () => void; text?: string }) {
  const tr = useT();
  const color = useColors();
  const box = { padding: 32, gap: 16, alignItems: 'center' as const };
  if (loading && !error) return <SkeletonRows />;
  if (error)
    return (
      <View style={box}>
        <Text tint={color.soft} style={{ textAlign: 'center' }}>{errorText(error, tr('error.load'))}</Text>
        {onRetry && <Button kind="plain" label={tr('common.retry')} onPress={onRetry} />}
      </View>
    );
  return <View style={box}><Text tint={color.soft} style={{ textAlign: 'center' }}>{text}</Text></View>;
}

export function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      {title && <Text size="big" weight={700} accessibilityRole="header">{title}</Text>}
      {children}
    </View>
  );
}

export function errorText(e: unknown, fallback = t('error.any')) {
  if (!(e instanceof ApiError)) return fallback;
  if (e.offline) return t('error.offline');
  if (e.status === 429) return t('error.slow');
  return fallback;
}

export function confirm(question: string, yes: Key, then: () => void) {
  if (Platform.OS === 'web') {
    if (globalThis.confirm(question)) then();
    return;
  }
  Alert.alert(question, undefined, [
    { text: t('common.back'), style: 'cancel' },
    { text: t(yes), style: 'destructive', onPress: then },
  ]);
}

const page = { width: '100%', alignSelf: 'center' } as const;
const shapes = (color: Colors) => ({
  page: { ...page, padding: 16, paddingBottom: 40, gap: 24, maxWidth: 640 },
  widePage: { ...page, padding: 28, paddingBottom: 56, gap: 28, maxWidth: 1320 },
  card: { backgroundColor: color.card, borderRadius: 26, overflow: 'hidden' as const },
  row: {
    flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12, minHeight: 64, paddingHorizontal: 18, paddingVertical: 12,
    borderBottomWidth: 1, borderColor: color.line,
  },
});
const made = new WeakMap<Colors, ReturnType<typeof shapes>>();
export function useStyles() {
  const color = useColors();
  if (!made.has(color)) made.set(color, shapes(color));
  return made.get(color)!;
}
