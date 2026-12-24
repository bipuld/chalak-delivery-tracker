import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { View } from 'react-native';

import { api } from '@/lib/api';
import { useT, when } from '@/lib/i18n';
import { useAuthOptions } from '@/lib/queries';
import { useColors } from '@/lib/theme';
import type { Role } from '@/lib/types';
import { useSave } from './Form';
import { Button, Icon, IconButton, Notice, Text, confirm, errorText, useStyles } from './ui';

interface Invitation { id: number; name: string; email: string; role: Role; sent_at: string; delivered: boolean; sending?: boolean; expired: boolean }

/** People who were invited and have not joined yet. */
export function Invitations() {
  const tr = useT();
  const color = useColors();
  const styles = useStyles();
  const save = useSave();
  const options = useAuthOptions().data;
  const ready = options?.email;
  const q = useQuery({ queryKey: ['invitations'], enabled: !!ready, refetchInterval: (x) => (x.state.data?.some((i) => i.sending) ? 3000 : false), queryFn: () => api<Invitation[]>('/api/invitations/') });
  if (!ready) return options ? <Notice text={tr('invite.off')} /> : null;
  const act = (id: number, method: 'POST' | 'DELETE') => void save.run(async () => { await api(`/api/invitations/${id}/`, { method }); await q.refetch(); });
  return (
    <>
      {!!q.data?.length && (
        <View style={styles.card}>
          {q.data.map((i) => (
            <View key={i.id} style={[styles.row, { paddingRight: 4 }]}>
              <Icon name="email-fast-outline" tint={color.soft} />
              <View style={{ flex: 1 }}>
                <Text weight={700} numberOfLines={1}>{i.name}</Text>
                <Text size="small" tint={color.soft} numberOfLines={1}>{i.email}</Text>
                <Text size="small" weight={600} tint={!i.sending && (i.expired || !i.delivered) ? color.red : color.soft}>{tr(i.sending ? 'invite.sending' : !i.delivered ? 'invite.notSent' : i.expired ? 'invite.old' : 'invite.waiting', { time: when(i.sent_at) })}</Text>
              </View>
              <IconButton icon="email-sync-outline" label={tr('invite.again')} onPress={() => act(i.id, 'POST')} />
              <IconButton icon="trash-can-outline" label={tr('person.remove')} onPress={() => confirm(tr('invite.remove'), 'person.remove', () => act(i.id, 'DELETE'))} />
            </View>
          ))}
        </View>
      )}
      {!!save.error && <Notice tone="bad" text={errorText(save.error)} />}
      <Button icon="email-plus-outline" label={tr('invite.title')} onPress={() => router.push('/invite')} />
    </>
  );
}
