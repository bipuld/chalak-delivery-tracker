import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { useSave } from '@/components/Form';
import { IdentityTag } from '@/components/identity';
import { Blank, Button, Field, Icon, Notice, Text, errorText, useStyles } from '@/components/ui';
import { api } from '@/lib/api';
import { fullDay, useT } from '@/lib/i18n';
import { takePhoto } from '@/lib/photo';
import { cache, useIdentity } from '@/lib/queries';
import { useColors } from '@/lib/theme';
import type { DocumentKind, Identity } from '@/lib/types';

const KINDS: DocumentKind[] = ['selfie', 'licence', 'id_card', 'vehicle'];

export default function MyIdentity() {
  const tr = useT();
  const styles = useStyles();
  const color = useColors();
  const q = useIdentity();
  const save = useSave();
  const [busy, setBusy] = useState<DocumentKind | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const me = q.data;
  if (!me) return <Blank loading={q.isPending} error={q.error} onRetry={q.refetch} />;
  const keep = (x: Identity) => cache.setQueryData(['identity', 'me'], x);
  const expires = typed ?? me.licence_expires ?? '';

  const add = (kind: DocumentKind) =>
    save.run(async () => {
      const photo = await takePhoto(kind === 'selfie');
      setDenied(photo === 'denied');
      if (!photo || photo === 'denied') return;
      setBusy(kind);
      try {
        keep(await api<Identity>('/api/identity/', { method: 'PUT', body: { kind, photo } }));
      } finally {
        setBusy(null);
      }
    });
  const send = () => save.run(async () => void keep(await api<Identity>('/api/identity/', { method: 'POST', body: { licence_expires: expires.trim() } })));

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page}>
      <View style={{ gap: 8 }}>
        <IdentityTag state={me.state} />
        <Text tint={color.soft}>{me.state === 'pending' ? tr('id.pendingText') : me.state === 'verified' ? tr('id.verifiedText') : tr('id.why')}</Text>
        {me.state === 'rejected' && <Notice tone="bad" text={me.note} />}
        {me.licence_expires && <Text size="small">{tr('id.until', { day: fullDay(me.licence_expires) })}</Text>}
      </View>
      {me.state !== 'pending' && (
        <>
          <View style={styles.card}>
            {KINDS.map((kind) => {
              const have = me.documents.includes(kind);
              return (
                <View key={kind} style={[styles.row, { flexWrap: 'wrap' }]}>
                  <Icon name={have ? 'check-circle' : 'camera-outline'} tint={have ? color.green : color.soft} />
                  <View style={{ flex: 1, minWidth: 130 }}>
                    <Text weight={600}>{tr(`id.${kind}`)}</Text>
                    {(have || !me.required.includes(kind)) && <Text size="small" tint={color.soft}>{tr(have ? 'id.added' : 'id.optional')}</Text>}
                  </View>
                  <Button kind="plain" label={tr(have ? 'id.retake' : 'id.take')} busy={busy === kind} disabled={!!busy} style={{ minHeight: 44 }} onPress={() => void add(kind)} />
                </View>
              );
            })}
          </View>
          {denied && <Notice tone="bad" text={tr('delivery.photoDenied')} />}
          <Field label={tr('id.expires')} value={expires} onChangeText={setTyped} error={save.field('licence_expires')} placeholder="2030-12-31" keyboardType="numbers-and-punctuation" />
          {!!save.error && !save.field('licence_expires') && <Notice tone="bad" text={errorText(save.error)} />}
          {me.state !== 'verified' && (
            <Button icon="shield-check-outline" label={tr('id.send')} busy={save.busy && !busy} disabled={!me.required.every((k) => me.documents.includes(k)) || !expires.trim()} onPress={() => void send()} />
          )}
        </>
      )}
    </ScrollView>
  );
}
