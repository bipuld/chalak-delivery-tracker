import { useState } from 'react';

import { Form, useSave } from '@/components/Form';
import { Choice, Field, Text } from '@/components/ui';
import { api } from '@/lib/api';
import { goBack } from '@/lib/back';
import { LANGUAGES, useLang, useT } from '@/lib/i18n';
import { cache } from '@/lib/queries';
import { useRegion } from '@/lib/region';
import { useColors } from '@/lib/theme';
import type { Lang, Role } from '@/lib/types';

export default function Invite() {
  const tr = useT();
  const color = useColors();
  const save = useSave();
  const here = useRegion();
  const mine = useLang((s) => s.lang);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<Role>('driver');
  const [language, setLanguage] = useState<Lang>(mine);
  const go = () =>
    save.run(async () => {
      await api('/api/invitations/', { method: 'POST', body: { name: name.trim(), email: email.trim(), phone: phone.trim(), role, language } });
      await cache.invalidateQueries({ queryKey: ['invitations'] });
      goBack();
    });
  return (
    <Form save={save} label={tr('invite.send')} onSave={go} ready={!!(name.trim() && email.includes('@'))} fields={['name', 'email', 'phone']}>
      <Text tint={color.soft}>{tr('invite.why')}</Text>
      <Choice<Role> value={role} onChange={setRole} options={[{ value: 'driver', label: tr('settings.role.driver'), icon: 'steering' }, { value: 'dispatcher', label: tr('settings.role.dispatcher'), icon: 'headset' }]} />
      <Field label={tr('team.name')} value={name} onChangeText={setName} error={save.field('name')} />
      <Field label={tr('invite.email')} value={email} onChangeText={setEmail} error={save.field('email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
      <Field label={tr('invite.phone')} value={phone} onChangeText={setPhone} error={save.field('phone')} keyboardType="phone-pad" placeholder={here.example} />
      <Text weight={600} size="small">{tr('invite.language')}</Text>
      <Choice<Lang> value={language} onChange={setLanguage} options={LANGUAGES} />
    </Form>
  );
}
