import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, View } from 'react-native';

import { useSave } from '@/components/Form';
import { IdentityTag } from '@/components/identity';
import { Blank, Button, Choice, Field, Icon, Notice, Text, confirm, errorText, useStyles } from '@/components/ui';
import { api, useSession } from '@/lib/api';
import { fullDay, useT } from '@/lib/i18n';
import { takePhoto } from '@/lib/photo';
import { cache, useDocument, useIdentity } from '@/lib/queries';
import { useRegion } from '@/lib/region';
import { useColors } from '@/lib/theme';
import type { DocumentKind, IdType, Identity } from '@/lib/types';

const KINDS: DocumentKind[] = ['selfie', 'licence', 'vehicle'];

/** One side of the ID: an empty frame to fill, or the photo that is there. */
function Page({ kind, label, have, busy, version, onPress }: { kind: DocumentKind; label: string; have: boolean; busy: boolean; version: number; onPress: () => void }) {
  const tr = useT();
  const color = useColors();
  const id = useSession((s) => s.user!.id);
  const photo = useDocument(id, kind, version, have).data;
  return (
    <Pressable
      onPress={onPress} disabled={busy} accessibilityRole="button" accessibilityLabel={`${label}, ${tr(have ? 'id.retake' : 'id.take')}`}
      style={({ pressed }) => ({
        flex: 1, height: 150, borderRadius: 24, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', gap: 6, padding: 12,
        borderWidth: 2, borderStyle: have ? 'solid' : 'dashed', borderColor: have ? color.green : color.edge, backgroundColor: color.card, transform: [{ scale: pressed ? 0.97 : 1 }],
      })}
    >
      {have && photo && <Image source={{ uri: photo }} resizeMode="cover" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />}
      {busy ? <ActivityIndicator color={color.main} /> : (
        <View style={{ alignItems: 'center', gap: 3, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: color.card }}>
          <Icon name={have ? 'check-circle' : 'camera-plus-outline'} tint={have ? color.green : color.text} />
          <Text weight={700}>{label}</Text>
          <Text size="small" tint={color.soft}>{tr(have ? 'id.retake' : 'id.take')}</Text>
        </View>
      )}
    </Pressable>
  );
}

export default function MyIdentity() {
  const tr = useT();
  const styles = useStyles();
  const color = useColors();
  const q = useIdentity();
  const save = useSave();
  const [busy, setBusy] = useState<DocumentKind | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const types = useRegion().ids as IdType[];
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
  const choose = (id_type: IdType) => save.run(async () => void keep(await api<Identity>('/api/identity/', { method: 'PATCH', body: { id_type } })));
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
          <View style={{ gap: 10 }}>
            <Text size="big" weight={700}>{tr('id.which')}</Text>
            <Choice<IdType>
              value={me.id_type} options={types.map((t) => ({ value: t, label: tr(`id.${t}`) }))}
              onChange={(t) => (t === me.id_type ? undefined : me.documents.includes('id_card') || me.documents.includes('id_back') ? confirm(tr('id.switch'), 'id.change', () => void choose(t)) : void choose(t))}
            />
            <View style={{ flexDirection: 'row', gap: 12 }}>
              {(me.id_type === 'passport' ? (['id_card'] as const) : (['id_card', 'id_back'] as const)).map((kind) => (
                <Page key={kind} kind={kind} label={tr(me.id_type === 'passport' ? 'id.page' : kind === 'id_card' ? 'id.front' : 'id.back')} have={me.documents.includes(kind)} busy={busy === kind} version={q.dataUpdatedAt} onPress={() => void add(kind)} />
              ))}
            </View>
          </View>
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
