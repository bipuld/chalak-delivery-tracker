import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { Button, Choice, Section, Text, color, confirm, styles } from '@/components/ui';
import { api, setUser, useSession } from '@/lib/api';
import { setLang, useLang, useT } from '@/lib/i18n';
import { cache, signOut } from '@/lib/queries';
import { useDuty } from '@/lib/tracking';
import type { Lang, User } from '@/lib/types';

export default function Settings() {
  const tr = useT();
  const user = useSession((s) => s.user);
  const lang = useLang((s) => s.lang);
  const duty = useDuty((s) => s.duty);
  const [busy, setBusy] = useState(false);
  if (!user) return null;

  async function change(language: Lang) {
    setLang(language);
    await setUser({ ...user!, language });
    // The server uses it for notifications. Without a signal, this phone still changes.
    await api<User>('/api/me/', { method: 'PATCH', body: { language } }).catch(() => undefined);
    void cache.invalidateQueries({ queryKey: ['notices'] });
  }
  const leave = () => {
    setBusy(true);
    void signOut().finally(() => setBusy(false));
  };

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View>
        <Text size="title" weight={700}>{user.name}</Text>
        <Text tint={color.soft}>{`${tr(`settings.role.${user.role}`)}, ${user.company_name}`}</Text>
        <Text tint={color.soft}>{user.phone}</Text>
      </View>
      <Section title={tr('settings.language')}>
        <Choice<Lang> value={lang} onChange={(l) => void change(l)} options={[{ value: 'en', label: 'English' }, { value: 'ne', label: 'नेपाली' }]} />
      </Section>
      <Button
        kind="danger" label={tr('settings.signOut')} busy={busy}
        onPress={() => (duty ? confirm(tr('settings.signOutDuty'), 'settings.signOut', leave) : leave())}
      />
    </ScrollView>
  );
}
