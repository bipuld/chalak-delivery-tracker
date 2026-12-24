import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { ApiError } from '@/lib/api';
import { t, useT } from '@/lib/i18n';
import { useColors } from '@/lib/theme';
import { useSave } from './Form';
import { Button, Field, Notice, Text, errorText } from './ui';

const PAUSE = 60;

/** After too many codes, how long to wait, in the person's language. */
export const waitText = (e: unknown) => {
  const n = e instanceof ApiError ? e.field('wait') : undefined;
  return n ? t('resend.wait', { n }) : undefined;
};

/** The field for a code from an email or SMS, with a button for a new one after a minute. */
export function CodeField({ value, onChange, error, again }: { value: string; onChange: (code: string) => void; error?: string; again?: () => Promise<void> }) {
  const tr = useT();
  const color = useColors();
  const save = useSave();
  const [until, setUntil] = useState(() => Date.now() + PAUSE * 1000);
  const [now, setNow] = useState(Date.now);
  const [fresh, setFresh] = useState(false);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  useEffect(() => {
    if (!again || !left) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [again, left]);
  const resend = () => {
    setFresh(false);
    void save.run(async () => {
      await again!();
      onChange('');
      setFresh(true);
      setNow(Date.now());
      setUntil(Date.now() + PAUSE * 1000);
    });
  };
  return (
    <View style={{ gap: 10 }}>
      <Field label={tr('forgot.code')} value={value} onChangeText={(v) => onChange(v.replace(/\D/g, '').slice(0, 6))} error={error} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" autoFocus />
      {fresh && <Notice text={tr('resend.fresh')} />}
      {!!save.error && <Notice tone="bad" text={waitText(save.error) ?? errorText(save.error, save.error instanceof ApiError ? save.error.field() : undefined)} />}
      {again && (
        <>
          <Text size="small" tint={color.soft}>{tr('resend.none')}</Text>
          <Button kind="plain" icon="refresh" label={left ? tr('resend.in', { n: String(left) }) : tr('resend.again')} busy={save.busy} disabled={left > 0} onPress={resend} />
        </>
      )}
    </View>
  );
}
