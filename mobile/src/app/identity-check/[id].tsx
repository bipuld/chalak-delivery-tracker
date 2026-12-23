import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Image, ScrollView, View } from 'react-native';

import { useSave } from '@/components/Form';
import { IdentityTag } from '@/components/identity';
import { Blank, Button, Field, Notice, Section, Text, confirm, errorText, useStyles } from '@/components/ui';
import { api } from '@/lib/api';
import { fullDay, isoDay, useT, when } from '@/lib/i18n';
import { cache, useDocument, useDrivers, useIdentity } from '@/lib/queries';
import { useColors } from '@/lib/theme';
import type { DocumentKind, IdType, Identity } from '@/lib/types';
import { useWide } from '@/lib/wide';

export default function CheckIdentity() {
  const tr = useT();
  const styles = useStyles();
  const color = useColors();
  const wide = useWide();
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  const driver = useDrivers().data?.find((d) => d.id === id);
  const q = useIdentity(id);
  const save = useSave();
  const [note, setNote] = useState('');
  const [back, setBack] = useState(false);
  const x = q.data;
  if (!x) return <Blank loading={q.isPending} error={q.error} onRetry={q.refetch} />;

  const review = (approve: boolean) =>
    save.run(async () => {
      cache.setQueryData(['identity', id], await api<Identity>(`/api/identity/${id}/`, { method: 'POST', body: { approve, note: approve ? '' : note.trim() } }));
      setBack(false);
      void cache.invalidateQueries({ queryKey: ['drivers'] });
    });
  const remove = () =>
    save.run(async () => {
      await api(`/api/identity/${id}/`, { method: 'DELETE' });
      await q.refetch();
    });

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={wide ? styles.widePage : styles.page}>
      <Stack.Screen options={{ title: driver?.name ?? '' }} />
      <View style={{ gap: 6 }}>
        <IdentityTag state={x.state} />
        {x.licence_expires && (
          <Text weight={600} tint={x.licence_expires < isoDay() ? color.red : color.text}>
            {x.licence_expires < isoDay() ? tr('id.expired') : tr('id.until', { day: fullDay(x.licence_expires) })}
          </Text>
        )}
        {x.checked_at && <Text size="small" tint={color.soft}>{tr('id.by', { name: x.checked_by, time: when(x.checked_at) })}</Text>}
        {x.state === 'rejected' && <Text>{x.note}</Text>}
      </View>
      {x.documents.length === 0 ? (
        <Blank loading={false} text={tr('id.empty')} />
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 20 }}>
          {x.documents.map((kind) => <Photo key={kind} driver={id} type={x.id_type} kind={kind} version={q.dataUpdatedAt} />)}
        </View>
      )}
      {!!save.error && !save.field('note') && <Notice tone="bad" text={errorText(save.error)} />}
      {x.state === 'pending' &&
        (back ? (
          <Section title={tr('id.reject')}>
            <Field label={tr('id.reason')} value={note} onChangeText={setNote} error={save.field('note')} maxLength={255} autoFocus />
            <Button kind="danger" label={tr('id.reject')} busy={save.busy} disabled={!note.trim()} onPress={() => void review(false)} />
            <Button kind="plain" icon="arrow-left" label={tr('common.back')} onPress={() => setBack(false)} />
          </Section>
        ) : (
          <View style={{ gap: 10, maxWidth: 600 }}>
            <Notice text={tr('id.compare')} />
            <Button icon="shield-check" label={tr('id.approve')} busy={save.busy} onPress={() => void review(true)} />
            <Button kind="danger" label={tr('id.reject')} onPress={() => setBack(true)} />
          </View>
        ))}
      {x.state !== 'pending' && x.documents.length > 0 && (
        <Button kind="danger" icon="delete-outline" label={tr('id.delete')} busy={save.busy} style={{ maxWidth: 600 }} onPress={() => confirm(tr('id.deleteAsk'), 'id.delete', () => void remove())} />
      )}
    </ScrollView>
  );
}

function Photo({ driver, type, kind, version }: { driver: number; type: IdType; kind: DocumentKind; version: number }) {
  const tr = useT();
  const color = useColors();
  const label = kind === 'id_card' || kind === 'id_back' ? `${tr(`id.${type}`)}, ${tr(type === 'passport' ? 'id.page' : kind === 'id_card' ? 'id.front' : 'id.back')}` : tr(`id.${kind}`);
  const q = useDocument(driver, kind, version);
  return (
    <View style={{ gap: 6, flexBasis: 300, flexGrow: 1 }}>
      <Text weight={600}>{label}</Text>
      {q.data ? (
        <Image source={{ uri: q.data }} accessibilityLabel={label} resizeMode="contain" style={{ width: '100%', height: 300, borderRadius: 14, backgroundColor: color.map }} />
      ) : (
        <Blank loading={q.isPending} error={q.error} onRetry={q.refetch} />
      )}
    </View>
  );
}
