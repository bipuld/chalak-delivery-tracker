import { Pressable, View } from 'react-native';

import { useSession } from '@/lib/api';
import { startCall } from '@/lib/calls';
import { digits, useT, when } from '@/lib/i18n';
import { useCalls } from '@/lib/queries';
import { useColors } from '@/lib/theme';
import { Blank, Icon, Section, Text, useStyles } from './ui';

export function CallHistory() {
  const tr = useT();
  const color = useColors();
  const styles = useStyles();
  const me = useSession((s) => s.user?.id);
  const q = useCalls();
  return (
    <Section title={tr('call.recent')}>
      <View style={styles.card}>
        {q.data?.length ? (
          q.data.slice(0, 12).map((c) => {
            const missed = c.state === 'missed' || c.state === 'declined';
            const time = `${Math.floor(c.seconds / 60)}:${String(c.seconds % 60).padStart(2, '0')}`;
            return (
              <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={`${tr('call.voice')} ${c.name}`} style={styles.row} onPress={() => void startCall(c.chat, c.video)}>
                <Icon name={c.video ? 'video-outline' : 'phone-outline'} tint={missed ? color.red : color.soft} />
                <View style={{ flex: 1 }}>
                  <Text weight={600}>{c.name}</Text>
                  <Text size="small" tint={missed ? color.red : color.soft}>
                    {`${tr(missed ? 'call.missed' : c.caller === me ? 'call.out' : 'call.in')}, ${when(c.created_at)}`}
                  </Text>
                </View>
                {c.seconds > 0 && <Text size="small" tint={color.soft}>{digits(time)}</Text>}
              </Pressable>
            );
          })
        ) : (
          <Blank loading={q.isPending} error={q.error} onRetry={q.refetch} text={tr('call.none')} />
        )}
      </View>
    </Section>
  );
}
