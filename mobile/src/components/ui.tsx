import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useState, type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator, Alert, Platform, Pressable, StyleSheet, Switch, Text as RNText, TextInput, View,
  type TextInputProps, type TextProps, type ViewStyle,
} from 'react-native';

import { ApiError } from '@/lib/api';
import { t, useT, type Key } from '@/lib/i18n';
import type { Status, VehicleKind } from '@/lib/types';

export const color = {
  ink: '#1B2126', soft: '#5C6770', line: '#D9DEE2', paper: '#F3F5F6', white: '#FFFFFF',
  gold: '#F0A202', goldPale: '#FDF1D6', green: '#1B7F4B', red: '#BF3326', blue: '#2B62B8',
};
export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

const sizes = {
  title: { fontSize: 26, lineHeight: 34 }, big: { fontSize: 19, lineHeight: 26 },
  body: { fontSize: 16, lineHeight: 23 }, small: { fontSize: 14, lineHeight: 20 },
};
type Weight = 400 | 600 | 700;

/** Mukta covers Latin and Devanagari, so both languages look like one app. */
export function Text({
  size = 'body', weight = 400, tint = color.ink, style, ...rest
}: TextProps & { size?: keyof typeof sizes; weight?: Weight; tint?: string }) {
  return <RNText {...rest} style={[sizes[size], { fontFamily: `Mukta${weight}`, color: tint }, style]} />;
}

export function Icon({ name, size = 22, tint = color.ink }: { name: IconName; size?: number; tint?: string }) {
  return <MaterialCommunityIcons name={name} size={size} color={tint} aria-hidden accessibilityElementsHidden importantForAccessibility="no" />;
}

export function Button({
  label, onPress, kind = 'main', icon, busy = false, disabled = false, style,
}: {
  label: string; onPress: () => void; kind?: 'main' | 'gold' | 'plain' | 'danger';
  icon?: IconName; busy?: boolean; disabled?: boolean; style?: ViewStyle;
}) {
  const tint = kind === 'main' ? color.white : kind === 'danger' ? color.red : color.ink;
  const off = busy || disabled;
  return (
    <Pressable
      onPress={onPress} disabled={off} accessibilityRole="button"
      accessibilityState={{ disabled: off, busy }}
      style={({ pressed }) => [
        styles.button,
        kind === 'main' && { backgroundColor: color.ink },
        kind === 'gold' && { backgroundColor: color.gold },
        (kind === 'plain' || kind === 'danger') && styles.outlined,
        (pressed || off) && { opacity: 0.6 },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={tint} /> : icon && <Icon name={icon} tint={tint} />}
      <Text weight={600} tint={tint} style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, badge = 0 }: { icon: IconName; label: string; onPress: () => void; badge?: number }) {
  return (
    <Pressable
      onPress={onPress} accessibilityRole="button"
      accessibilityLabel={badge ? `${label} (${badge})` : label}
      style={({ pressed }) => [styles.iconButton, pressed && { opacity: 0.5 }]}
    >
      <Icon name={icon} size={24} />
      {badge > 0 && <View style={styles.badge} />}
    </Pressable>
  );
}

export function Field({ label, hint, error, style, ...rest }: TextInputProps & { label: string; hint?: string; error?: string }) {
  return (
    <View style={{ gap: 4 }}>
      <Text size="small" weight={600}>{label}</Text>
      <TextInput
        accessibilityLabel={label} placeholderTextColor={color.soft} {...rest}
        style={[styles.input, rest.multiline && styles.multiline, !!error && { borderColor: color.red }, style]}
      />
      {(error || hint) && <Text size="small" tint={error ? color.red : color.soft}>{error || hint}</Text>}
    </View>
  );
}

export function PasswordField(props: TextInputProps & { label: string; hint?: string; error?: string }) {
  const tr = useT();
  const [shown, setShown] = useState(false);
  return (
    <View>
      <Field {...props} secureTextEntry={!shown} autoCapitalize="none" autoCorrect={false} style={{ paddingRight: 52 }} />
      <View style={{ position: 'absolute', right: 3, top: 27 }}>
        <IconButton icon={shown ? 'eye-off-outline' : 'eye-outline'} label={tr(shown ? 'login.hide' : 'login.show')} onPress={() => setShown(!shown)} />
      </View>
    </View>
  );
}

export function UrgentTag() {
  const tr = useT();
  return (
    <View style={{ backgroundColor: color.red, borderRadius: 4, paddingHorizontal: 7 }}>
      <Text size="small" weight={700} tint={color.white}>{tr('delivery.urgent')}</Text>
    </View>
  );
}

export function Stars({ n }: { n: number }) {
  const tr = useT();
  return (
    <View style={{ flexDirection: 'row' }} accessible accessibilityLabel={tr('delivery.stars', { n })}>
      {[1, 2, 3, 4, 5].map((i) => <Icon key={i} name={i <= Math.round(n) ? 'star' : 'star-outline'} size={20} tint="#C07F00" />)}
    </View>
  );
}

export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={[styles.row, { minHeight: 48 }]}>
      <Text style={{ flex: 1 }}>{label}</Text>
      <Switch
        value={value} onValueChange={onChange} accessibilityLabel={label}
        trackColor={{ true: color.green, false: '#AEB7BE' }} thumbColor={color.white}
      />
    </View>
  );
}

export function Choice<T extends string | number | null>({
  options, value, onChange,
}: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <View style={styles.choices} accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={String(o.value)} onPress={() => onChange(o.value)}
            accessibilityRole="radio" accessibilityState={{ checked: on }}
            style={[styles.choice, on && { backgroundColor: color.ink, borderColor: color.ink }]}
          >
            <Text weight={600} tint={on ? color.white : color.ink}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const statusLook: Record<Status, { icon: IconName; tint: string }> = {
  pending: { icon: 'account-question-outline', tint: color.soft },
  assigned: { icon: 'account-check-outline', tint: color.blue },
  on_the_way: { icon: 'truck-fast-outline', tint: '#8F5D00' },
  delivered: { icon: 'check-circle-outline', tint: color.green },
  failed: { icon: 'alert-circle-outline', tint: color.red },
  cancelled: { icon: 'cancel', tint: color.soft },
};
export function StatusTag({ status }: { status: Status }) {
  const tr = useT();
  const { icon, tint } = statusLook[status];
  return (
    <View style={[styles.row, { gap: 4 }]}>
      <Icon name={icon} size={18} tint={tint} />
      <Text size="small" weight={600} tint={tint}>{tr(`status.${status}`)}</Text>
    </View>
  );
}

export const vehicleIcon: Record<VehicleKind, IconName> = {
  bike: 'motorbike', scooter: 'moped', van: 'van-utility', pickup: 'car-pickup', truck: 'truck',
};
/** Drawn like the plate on the vehicle: red for two-wheelers, black for goods vehicles. */
export function Plate({ plate, kind }: { plate: string; kind?: VehicleKind }) {
  const two = kind === 'bike' || kind === 'scooter';
  return (
    <View style={[styles.plate, { backgroundColor: two ? '#B3202A' : '#111111' }]}>
      <Text size="small" weight={700} tint={color.white} style={{ letterSpacing: 0.5 }}>{plate}</Text>
    </View>
  );
}

export function Notice({ text, tone = 'info', action }: { text: string; tone?: 'info' | 'bad'; action?: { label: string; onPress: () => void } }) {
  return (
    <View style={[styles.notice, tone === 'bad' && { backgroundColor: '#FBE6E3' }]} accessibilityLiveRegion="polite">
      <Icon name={tone === 'bad' ? 'alert-circle-outline' : 'information-outline'} size={20} tint={tone === 'bad' ? color.red : color.ink} />
      <Text size="small" style={{ flex: 1 }}>{text}</Text>
      {action && (
        <Pressable onPress={action.onPress} accessibilityRole="button" hitSlop={12}>
          <Text size="small" weight={700} style={{ textDecorationLine: 'underline' }}>{action.label}</Text>
        </Pressable>
      )}
    </View>
  );
}

/** What a list or screen shows while it has nothing to show. */
export function Blank({ loading, error, onRetry, text }: { loading: boolean; error?: unknown; onRetry?: () => void; text?: string }) {
  const tr = useT();
  if (loading && !error) return <ActivityIndicator color={color.ink} style={{ margin: 40 }} />;
  if (error)
    return (
      <View style={styles.blank}>
        <Text tint={color.soft} style={{ textAlign: 'center' }}>{errorText(error, tr('error.load'))}</Text>
        {onRetry && <Button kind="plain" label={tr('common.retry')} onPress={onRetry} />}
      </View>
    );
  return <View style={styles.blank}><Text tint={color.soft} style={{ textAlign: 'center' }}>{text}</Text></View>;
}

export function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      {title && <Text size="big" weight={600} accessibilityRole="header">{title}</Text>}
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

export const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 48, gap: 24, width: '100%', maxWidth: 640, alignSelf: 'center' },
  widePage: { padding: 28, paddingBottom: 56, gap: 28, width: '100%', maxWidth: 1180, alignSelf: 'center' },
  card: { backgroundColor: '#FFFFFF', borderRadius: 12, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  line: { height: StyleSheet.hairlineWidth, backgroundColor: '#B9C1C7' },
  button: { minHeight: 52, borderRadius: 10, paddingHorizontal: 18, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  buttonText: { flexShrink: 1, textAlign: 'center' },
  outlined: { borderWidth: 1, borderColor: '#AEB7BE', backgroundColor: color.white },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 9, right: 9, width: 11, height: 11, borderRadius: 6, backgroundColor: color.red, borderWidth: 2, borderColor: color.white },
  input: { minHeight: 50, borderWidth: 1, borderColor: '#AEB7BE', borderRadius: 10, backgroundColor: color.white, paddingHorizontal: 14, fontFamily: 'Mukta400', fontSize: 17, color: color.ink },
  multiline: { minHeight: 90, paddingTop: 12, textAlignVertical: 'top' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: '#AEB7BE', backgroundColor: color.white },
  plate: { borderRadius: 4, borderWidth: 1.5, borderColor: color.white, paddingHorizontal: 7, alignSelf: 'flex-start', outlineWidth: 1, outlineColor: '#111111', outlineStyle: 'solid' },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: color.goldPale, borderRadius: 10, padding: 12 },
  blank: { padding: 32, gap: 16, alignItems: 'center' },
});
