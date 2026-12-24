import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, Share, View } from 'react-native';

import { useSave } from '@/components/Form';
import { Blank, Button, Field, Icon, IconButton, Notice, Section, Text, confirm, errorText, useStyles } from '@/components/ui';
import { api } from '@/lib/api';
import { API_URL } from '@/lib/config';
import { useT, when } from '@/lib/i18n';
import { cache } from '@/lib/queries';
import { useColors } from '@/lib/theme';

interface Key { id: number; name: string; start: string; created_at: string; last_used_at: string | null }
interface Hook { id: string; url: string; active: boolean; secret: string; last_at: string | null; last_result: string; failures: number }

/** A value to take to another program. */
function Secret({ text }: { text: string }) {
  const tr = useT();
  const color = useColors();
  const [done, setDone] = useState(false);
  const copy = async () => {
    if (Platform.OS === 'web') await navigator.clipboard.writeText(text).then(() => setDone(true), () => undefined);
    else await Share.share({ message: text });
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: color.press, borderRadius: 18, paddingLeft: 14 }}>
      <Text selectable size="small" weight={600} style={{ flex: 1, paddingVertical: 10 }}>{text}</Text>
      <IconButton icon={done ? 'check' : 'content-copy'} label={tr(done ? 'connect.copied' : 'connect.copy')} onPress={() => void copy()} />
    </View>
  );
}

export default function Connect() {
  const tr = useT();
  const styles = useStyles();
  const color = useColors();
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page}>
      <Text tint={color.soft}>{tr('connect.why')}</Text>
      <Button kind="plain" icon="book-open-variant" label={tr('connect.docs')} onPress={() => void Linking.openURL('https://github.com/bipuld/chalak-delivery-tracker/blob/main/docs/CONNECT.md')} />
      <Keys />
      <Hooks />
    </ScrollView>
  );
}

function Keys() {
  const tr = useT();
  const styles = useStyles();
  const color = useColors();
  const save = useSave();
  const [name, setName] = useState('');
  const [fresh, setFresh] = useState('');
  const q = useQuery({ queryKey: ['keys'], meta: { keep: false }, queryFn: () => api<Key[]>('/api/keys/') });
  const again = () => cache.invalidateQueries({ queryKey: ['keys'] });
  const make = () =>
    save.run(async () => {
      setFresh((await api<{ key: string }>('/api/keys/', { method: 'POST', body: { name: name.trim() } })).key);
      setName('');
      await again();
    });
  const remove = (id: number) => void save.run(async () => { await api(`/api/keys/${id}/`, { method: 'DELETE' }); setFresh(''); await again(); });
  return (
    <Section title={tr('connect.keys')}>
      <Text size="small" tint={color.soft}>{tr('connect.keysHint')}</Text>
      {!!fresh && <View style={{ gap: 8 }}><Notice text={tr('connect.once')} /><Secret text={fresh} /></View>}
      {!q.data ? <Blank loading={q.isPending} error={q.error} onRetry={q.refetch} /> : q.data.length > 0 && (
        <View style={styles.card}>
          {q.data.map((k) => (
            <View key={k.id} style={[styles.row, { paddingRight: 6 }]}>
              <Icon name="key-variant" tint={color.soft} />
              <View style={{ flex: 1 }}>
                <Text weight={700} numberOfLines={1}>{k.name}</Text>
                <Text size="small" tint={color.soft}>{`${k.start}…  ${k.last_used_at ? tr('connect.used', { time: when(k.last_used_at) }) : tr('connect.never')}`}</Text>
              </View>
              <IconButton icon="trash-can-outline" label={tr('person.remove')} onPress={() => confirm(tr('connect.removeKey'), 'person.remove', () => remove(k.id))} />
            </View>
          ))}
        </View>
      )}
      <Field label={tr('connect.keyName')} value={name} onChangeText={setName} error={save.field('name')} maxLength={60} />
      {!!save.error && !save.field('name') && <Notice tone="bad" text={errorText(save.error)} />}
      <Button icon="key-plus" label={tr('connect.make')} busy={save.busy} disabled={!name.trim()} onPress={make} />
    </Section>
  );
}

function Hooks() {
  const tr = useT();
  const color = useColors();
  const save = useSave();
  const [url, setUrl] = useState('');
  const q = useQuery({ queryKey: ['webhooks'], meta: { keep: false }, queryFn: () => api<Hook[]>('/api/webhooks/') });
  const add = () => save.run(async () => { await api('/api/webhooks/', { method: 'POST', body: { url: url.trim() } }); setUrl(''); await q.refetch(); });
  return (
    <Section title={tr('connect.hooks')}>
      <Text size="small" tint={color.soft}>{tr('connect.hooksHint')}</Text>
      {q.data?.map((h) => <HookCard key={h.id} h={h} again={q.refetch} />)}
      <Field label={tr('connect.url')} value={url} onChangeText={setUrl} error={save.field('url')} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://" />
      {!!save.error && !save.field('url') && <Notice tone="bad" text={errorText(save.error)} />}
      <Button icon="webhook" label={tr('connect.add')} busy={save.busy} disabled={!url.trim()} onPress={add} />
    </Section>
  );
}

function HookCard({ h, again }: { h: Hook; again: () => unknown }) {
  const tr = useT();
  const color = useColors();
  const save = useSave();
  const [open, setOpen] = useState(false);
  const act = (work: () => Promise<unknown>) => void save.run(async () => { await work(); await again(); });
  const good = h.last_result.startsWith('HTTP 2');
  return (
    <View style={{ backgroundColor: color.card, borderRadius: 26, padding: 16, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text weight={700} selectable numberOfLines={2}>{h.url}</Text>
          {!h.active ? <Text size="small" weight={600} tint={color.red}>{tr('connect.off')}</Text>
            : !!h.last_at && <Text size="small" weight={600} tint={good ? color.green : color.red}>{`${tr(good ? 'connect.works' : 'connect.broken', { result: h.last_result })}, ${when(h.last_at)}`}</Text>}
        </View>
        <IconButton icon="trash-can-outline" label={tr('person.remove')} onPress={() => confirm(tr('connect.removeHook'), 'person.remove', () => act(() => api(`/api/webhooks/${h.id}/`, { method: 'DELETE' })))} />
      </View>
      {open ? <View style={{ gap: 6 }}><Text size="small" weight={600}>{tr('connect.secret')}</Text><Secret text={h.secret} /></View>
        : <Pressable accessibilityRole="button" onPress={() => setOpen(true)} hitSlop={8}><Text size="small" weight={600} style={{ textDecorationLine: 'underline' }}>{tr('connect.showSecret')}</Text></Pressable>}
      {!!save.error && <Notice tone="bad" text={errorText(save.error)} />}
      {h.active ? <Button kind="plain" icon="lightning-bolt-outline" label={tr('connect.test')} busy={save.busy} onPress={() => act(() => api(`/api/webhooks/${h.id}/test/`, { method: 'POST' }))} />
        : <Button kind="plain" icon="refresh" label={tr('connect.on')} busy={save.busy} onPress={() => act(() => api(`/api/webhooks/${h.id}/`, { method: 'PATCH', body: { active: true } }))} />}
    </View>
  );
}
