import { useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView } from 'react-native';

import { ApiError } from '@/lib/api';
import { Button, Notice, errorText, useStyles } from './ui';

/** Runs a save, keeps the button busy, and hands each field its own error. */
export function useSave() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  return {
    busy,
    error,
    field: (name: string) => (error instanceof ApiError && error.status === 400 ? error.field(name) : undefined),
    async run(save: () => Promise<void>) {
      setBusy(true);
      setError(undefined);
      try {
        await save();
      } catch (e) {
        setError(e);
      } finally {
        setBusy(false);
      }
    },
  };
}

export function Form({
  children, save, label, onSave, ready, fields,
}: { children: ReactNode; save: ReturnType<typeof useSave>; label: string; onSave: () => void; ready: boolean; fields: string[] }) {
  const styles = useStyles();
  const shownInField = fields.some((f) => save.field(f));
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={90} style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.page, { gap: 18 }]}>
        {children}
        {!!save.error && !shownInField && (
          <Notice tone="bad" text={errorText(save.error, save.error instanceof ApiError ? save.error.field() : undefined)} />
        )}
        <Button label={label} onPress={onSave} busy={save.busy} disabled={!ready} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
