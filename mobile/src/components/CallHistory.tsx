import { Pressable, View } from 'react-native';

import { useSession } from '@/lib/api';
import { startCall } from '@/lib/calls';
import { digits, useT, when } from '@/lib/i18n';
import { useCalls } from '@/lib/queries';
import { useColors } from '@/lib/theme';
import { Avatar, Blank, Icon, Section, Text, useStyles } from './ui';

export function CallHistory({ bare = false }: { bare?: boolean }) {
  const tr = useT();
  const color = useColors();
  const styles = useStyles();
  const me = useSession((s) => s.user?.id);
  const q = useCalls();
  const list = (
      <View style={bare ? undefined : styles.card}>
        {q.data?.length ? (
          q.data.slice(0, 12).map((c) => {
            const missed = c.state === 'missed' || c.state === 'declined';
            const time = `${Math.floor(c.seconds / 60)}:${String(c.seconds % 60).padStart(2, '0')}`;
            return (
              <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={`${tr('call.voice')} ${c.name}`} style={bare ? { flexDirection: 'row', alignItems: 'center', gap: 13, padding: 12, borderRadius: 24, backgroundColor: color.card } : styles.row} onPress={() => void startCall(c.chat, c.video)}>
                <Avatar id={c.person} name={c.group ? tr('chat.team') : c.name} />
                <View style={{ flex: 1 }}>
                  <Text weight={600}>{c.group ? tr('call.group') : c.name}</Text>
                  <Text size="small" tint={missed ? color.red : color.soft}>
                    {`${tr(missed ? 'call.missed' : c.caller === me ? 'call.out' : 'call.in')}, ${when(c.created_at)}`}
                  </Text>
                </View>
                <Icon name={c.video ? 'video-outline' : 'phone-outline'} size={20} tint={missed ? color.red : color.soft} />
                {c.seconds > 0 && <Text size="small" tint={color.soft}>{digits(time)}</Text>}
              </Pressable>
            );
          })
        ) : (
          <Blank loading={q.isPending} error={q.error} onRetry={q.refetch} text={tr('call.none')} />
        )}
      </View>
  );
  return bare ? list : <Section title={tr('call.recent')}>{list}</Section>;
}
