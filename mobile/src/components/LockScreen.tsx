import { useEffect, useRef } from 'react';
import { AppState, View } from 'react-native';

import { useSession } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { loadLock, unlock, useLock } from '@/lib/lock';
import { signOut } from '@/lib/queries';
import { Button, Icon, Text } from './ui';
import { useColors } from '@/lib/theme';

const AWAY_MS = 60000;

/** Covers the app until the owner of the phone is back. Sharing the position on duty carries on. */
export function LockScreen() {
  const color = useColors();
  const tr = useT();
  const { enabled, locked } = useLock();
  const signedIn = useSession((s) => !!s.user);
  const left = useRef(0);

  useEffect(() => void loadLock(), []);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') left.current = Date.now();
      if (s === 'active' && enabled && left.current && Date.now() - left.current > AWAY_MS) useLock.setState({ locked: true });
    });
    return () => sub.remove();
  }, [enabled]);
  useEffect(() => {
    if (locked && signedIn) void unlock(tr('lock.reason'));
  }, [locked, signedIn, tr]);

  if (!locked || !signedIn) return null;
  return (
    <View style={{ position: 'absolute', inset: 0, zIndex: 90, backgroundColor: color.sign, justifyContent: 'center', alignItems: 'center', gap: 20, padding: 32 }} accessibilityViewIsModal>
      <Icon name="lock-outline" size={48} tint={color.lane} />
      <Text size="title" weight={700} tint={color.onSign}>{tr('lock.title')}</Text>
      <Button kind="lane" icon="fingerprint" label={tr('lock.open')} onPress={() => void unlock(tr('lock.reason'))} style={{ alignSelf: 'stretch', maxWidth: 420 }} />
      <Button kind="plain" label={tr('settings.signOut')} onPress={() => void signOut().then(() => useLock.setState({ locked: false }))} style={{ alignSelf: 'stretch', maxWidth: 420 }} />
    </View>
  );
}
