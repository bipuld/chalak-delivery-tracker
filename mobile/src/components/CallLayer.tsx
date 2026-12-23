import { useMemo } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { answer, decline, hangUp, moved, useCall } from '@/lib/calls';
import { useSession } from '@/lib/api';
import { API_URL } from '@/lib/config';
import { useT } from '@/lib/i18n';
import { usePerson } from '@/lib/queries';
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
  const { call, setup, inside } = useCall();
  const edge = useSafeAreaInsets();
  const other = usePerson(call?.person);
  const title = call?.group ? tr('call.group') : call?.name ?? '';
  const starter = usePerson(call?.caller);
  const { top, bottom } = edge;
  const start = useMemo(
    () =>
      call && setup
        ? {
            ...setup, name: title, photo: other?.photo ?? '', base: API_URL, top: wide ? 0 : top, bottom: wide ? 0 : bottom,
            text: {
              connecting: tr('call.connecting'), again: tr('call.again'), failed: tr('call.failed'), denied: tr('call.denied'),
              insecure: tr('call.insecure'), weak: tr('call.weak'), mic: tr('call.mic'), cam: tr('call.cam'), flip: tr('call.flip'), end: tr('call.end'), waiting: tr('call.waiting'), people: tr('call.people', { n: '{n}' }),
            },
          }
        : null,
    [call, setup, tr, title, other?.photo, wide, top, bottom],
  );
  if (!call || !me) return null;
  const mine = call.caller === me;
  const talking = inside;
  const place = wide && talking
    ? { right: 24, bottom: 24, width: call.group ? 760 : 440, height: 620, borderRadius: 24, overflow: 'hidden' as const, boxShadow: '0 12px 40px rgba(0,0,0,0.45)' }
    : { inset: 0 };
  return (
    <View style={[{ position: 'absolute', zIndex: 60, backgroundColor: color.sign }, place]} accessibilityViewIsModal>
      {/* Loaded while it still rings, so the two are connected sooner after answering. */}
      <View style={talking && start ? { flex: 1 } : { position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' }}>
        <CallFrame
          key={call.id} call={call.id} video={call.video} start={start} onEnd={() => void hangUp()} onMoved={moved}
          onDenied={() => {
            toast(tr('call.cannot'), tr('call.denied'));
            void hangUp();
          }}
        />
      </View>
      {!(talking && start) && (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 28, paddingTop: 28 + top, paddingBottom: 28 + bottom }}>
          <Text weight={600} tint={color.signSoft}>
            {talking ? tr('call.connecting') : mine ? tr('call.calling') : tr('call.incoming', { kind: tr(call.video ? 'call.video' : 'call.voice') })}{call.group && !mine && starter ? ` ${starter.name}` : ''}
          </Text>
          <Avatar id={call.group ? call.caller : call.person} name={title} size={120} />
          <Text weight={800} tint={color.onSign} style={{ fontSize: 34, lineHeight: 44, textAlign: 'center' }}>{title}</Text>
          {call.group && <Text tint={color.onSign}>{tr('call.inside', { n: call.members.length })}</Text>}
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
