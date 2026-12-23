import { useMemo } from 'react';
import { View } from 'react-native';

import { answer, decline, hangUp, useCall } from '@/lib/calls';
import { useSession } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useColors } from '@/lib/theme';
import { toast } from '@/lib/toasts';
import { useWide } from '@/lib/wide';
import { CallFrame } from './CallFrame';
import { Avatar, Button, Text } from './ui';

/** Ringing and talking, on top of everything else. */
export function CallLayer() {
  const tr = useT();
  const color = useColors();
  const wide = useWide();
  const me = useSession((s) => s.user?.id);
  const { call, setup } = useCall();
  const start = useMemo(
    () =>
      call && setup
        ? {
            ...setup, name: call.name,
            text: {
              connecting: tr('call.connecting'), again: tr('call.again'), failed: tr('call.failed'), denied: tr('call.denied'),
              insecure: tr('call.insecure'), weak: tr('call.weak'), mic: tr('call.mic'), cam: tr('call.cam'), flip: tr('call.flip'), end: tr('call.end'),
            },
          }
        : null,
    [call, setup, tr],
  );
  if (!call || !me) return null;
  const mine = call.caller === me;
  const talking = call.state === 'active';
  const place = wide && talking
    ? { right: 24, bottom: 24, width: 440, height: 620, borderRadius: 24, overflow: 'hidden' as const, boxShadow: '0 12px 40px rgba(0,0,0,0.45)' }
    : { inset: 0 };
  return (
    <View style={[{ position: 'absolute', zIndex: 60, backgroundColor: color.sign }, place]} accessibilityViewIsModal>
      {/* Loaded while it still rings, so the two are connected sooner after answering. */}
      <View style={talking && start ? { flex: 1 } : { position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' }}>
        <CallFrame
          key={call.id} call={call.id} video={call.video} start={start} onEnd={() => void hangUp()}
          onDenied={() => {
            toast(tr('call.cannot'), tr('call.denied'));
            void hangUp();
          }}
        />
      </View>
      {!(talking && start) && (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 28 }}>
          <Text weight={600} tint={color.signSoft}>
            {talking ? tr('call.connecting') : mine ? tr('call.calling') : tr('call.incoming', { kind: tr(call.video ? 'call.video' : 'call.voice') })}
          </Text>
          <Avatar name={call.name} size={120} />
          <Text weight={800} tint={color.onSign} style={{ fontSize: 34, lineHeight: 44, textAlign: 'center' }}>{call.name}</Text>
          <Text size="small" tint={color.signSoft} style={{ textAlign: 'center', marginBottom: 28 }}>{tr('call.private')}</Text>
          <View style={{ flexDirection: 'row', gap: 14, width: '100%', maxWidth: 440 }}>
            {mine || talking ? (
              <Button kind="danger" icon="phone-hangup" label={tr('call.cancel')} style={{ flex: 1 }} onPress={() => void hangUp()} />
            ) : (
              <>
                <Button kind="danger" icon="phone-hangup" label={tr('call.decline')} style={{ flex: 1 }} onPress={() => void decline()} />
                <Button kind="lane" icon={call.video ? 'video' : 'phone'} label={tr('call.answer')} style={{ flex: 1 }} onPress={() => void answer()} />
              </>
            )}
          </View>
        </View>
      )}
    </View>
  );
}
