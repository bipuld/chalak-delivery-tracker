import { randomUUID } from 'expo-crypto';
import { useState } from 'react';
import { View } from 'react-native';

import { useSave } from '@/components/Form';
import { ApiError, api } from '@/lib/api';
import { money, useT, when, type Key } from '@/lib/i18n';
import { cache } from '@/lib/queries';
import { useColors } from '@/lib/theme';
import type { CashPerson, Handover } from '@/lib/types';
import { Avatar, Button, Field, Icon, Notice, Text, confirm, errorText, useStyles, type IconName } from './ui';

export const refreshCash = () => Promise.all([cache.invalidateQueries({ queryKey: ['cash'] }), cache.invalidateQueries({ queryKey: ['overview'] })]);
const amountOf = (typed: string) => typed.replace(/[,\s]/g, '');

/** To give, given and remaining, as three numbers and one bar. */
export function CashBar({ p }: { p: CashPerson }) {
  const tr = useT();
  const color = useColors();
  const all = Number(p.collected);
  const share = all ? Math.min(100, (Number(p.given) / all) * 100) : 0;
  const wait = all ? Math.min(100 - share, (Number(p.waiting) / all) * 100) : 0;
  const cell = (label: Key, value: string, strong = false) => (
    <View style={{ flex: strong ? 1.25 : 1, gap: 1 }}>
      <Text size="small" tint={color.soft}>{tr(label)}</Text>
      <Text weight={strong ? 800 : 700} numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: strong ? 19 : 16, lineHeight: 28 }}>{money(value)}</Text>
    </View>
  );
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {cell('cash.toGive', p.collected)}
        {cell('cash.given', p.given)}
        {cell('cash.left', p.held, true)}
      </View>
      <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(share) }} style={{ flexDirection: 'row', height: 10, borderRadius: 5, backgroundColor: color.press, overflow: 'hidden' }}>
        <View style={{ width: `${share}%`, backgroundColor: color.online }} />
        <View style={{ width: `${wait}%`, backgroundColor: color.lane }} />
      </View>
      {Number(p.waiting) > 0 && <Text size="small" weight={600} tint={color.amber}>{tr('cash.waitingOf', { amount: money(p.waiting) })}</Text>}
    </View>
  );
}

/** Type an amount and send it: a driver declares it, the office records it. What remains is worked out while typing. */
export function GiveCash({ p, office, onDone }: { p: CashPerson; office: boolean; onDone: () => void }) {
  const tr = useT();
  const save = useSave();
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [op] = useState(() => randomUUID()); // a second tap, or a retry after a lost signal, is not a second handover
  const n = Number(amountOf(amount));
  const left = Number(p.free) - (Number.isFinite(n) ? n : 0);
  const ok = n > 0 && left >= 0;
  const go = () =>
    save.run(async () => {
      await api('/api/cash/', { method: 'POST', body: { ...(office && { driver: p.id }), amount: amountOf(amount), note: note.trim(), op_id: op } });
      await refreshCash();
      onDone();
    });
  return (
    <View style={{ gap: 12 }}>
      <Field label={tr(office ? 'cash.amount' : 'cash.give')} value={amount} onChangeText={setAmount} error={save.field('amount')} keyboardType="decimal-pad" placeholder="0" autoFocus style={{ fontSize: 26, minHeight: 64 }} />
      <Button kind="plain" label={tr('cash.allOf', { amount: money(p.free) })} onPress={() => setAmount(p.free.replace(/\.00$/, ''))} />
      {n > 0 && <Notice tone={left < 0 ? 'bad' : 'info'} text={left < 0 ? tr('cash.tooMuch', { amount: money(p.free) }) : tr('cash.after', { amount: money(left) })} />}
      <Field label={tr('cash.note')} value={note} onChangeText={setNote} maxLength={255} />
      {!!save.error && !save.field('amount') && <Notice tone="bad" text={errorText(save.error)} />}
      <Button kind="lane" icon="cash-check" label={tr(office ? 'cash.save' : 'cash.declare')} busy={save.busy} disabled={!ok} onPress={go} />
      <Button kind="plain" icon="arrow-left" label={tr('common.back')} onPress={onDone} />
    </View>
  );
}

const looks: Record<Handover['status'], { icon: IconName; tint: 'amber' | 'green' | 'red' | 'soft' }> = {
  waiting: { icon: 'clock-outline', tint: 'amber' }, confirmed: { icon: 'check-circle', tint: 'green' }, rejected: { icon: 'close-circle', tint: 'red' },
  withdrawn: { icon: 'undo', tint: 'soft' }, void: { icon: 'cancel', tint: 'red' },
};

/** One handover with whatever this person may still do about it. */
export function HandoverCard({ h, office, showName = office }: { h: Handover; office: boolean; showName?: boolean }) {
  const tr = useT();
  const color = useColors();
  const styles = useStyles();
  const save = useSave();
  const [ask, setAsk] = useState<'confirm' | 'reject' | 'void' | 'object' | 'settle' | null>(null);
  const [amount, setAmount] = useState(h.amount.replace(/\.00$/, ''));
  const [reason, setReason] = useState('');
  const look = looks[h.status];
  const differs = h.status === 'confirmed' && h.declared != null && Number(h.declared) !== Number(h.amount);
  const act = (action: string, body: object = {}) =>
    save.run(async () => {
      try {
        await api(`/api/cash/${h.id}/${action}/`, { method: 'POST', body });
        setAsk(null);
      } finally {
        await refreshCash();
      }
    });
  return (
    <View style={[styles.card, { padding: 16, gap: 12 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        {showName && <Avatar id={h.driver} name={h.driver_name} />}
        <View style={{ flex: 1 }}>
          <Text size="big" weight={800} style={h.status === 'void' || h.status === 'rejected' ? { textDecorationLine: 'line-through' } : undefined}>{money(h.amount)}</Text>
          {showName && <Text size="small" weight={600}>{h.driver_name}</Text>}
          <Text size="small" tint={color.soft}>{[when(h.answered_at ?? h.created_at), h.status === 'confirmed' && h.received_by_name && tr('cash.by', { name: h.received_by_name }), h.note].filter(Boolean).join(', ')}</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Icon name={look.icon} tint={color[look.tint]} />
          <Text size="small" weight={700} tint={color[look.tint]}>{tr(`cash.s.${h.status}`)}</Text>
        </View>
      </View>
      {differs && <Notice text={tr('cash.differs', { said: money(h.declared!), counted: money(h.amount) })} />}
      {!!h.reason && <Text size="small">{h.reason}</Text>}
      {!!h.objection && <Notice tone="bad" text={tr('cash.objected', { reason: h.objection })} />}
      {ask ? (
        <View style={{ gap: 10 }}>
          {ask === 'confirm' && <Field label={tr('cash.counted')} value={amount} onChangeText={setAmount} error={save.field('amount')} keyboardType="decimal-pad" />}
          {(ask !== 'confirm' || Number(amountOf(amount)) !== Number(h.amount)) && <Field label={tr(ask === 'settle' ? 'cash.answer' : 'cash.why')} value={reason} onChangeText={setReason} error={save.field('reason')} maxLength={255} />}
          <Button
            kind={ask === 'confirm' || ask === 'settle' ? 'lane' : 'danger'} label={tr(`cash.do.${ask}`)} busy={save.busy}
            disabled={ask === 'confirm' ? !(Number(amountOf(amount)) > 0) || (Number(amountOf(amount)) !== Number(h.amount) && !reason.trim()) : !reason.trim()}
            onPress={() => void act(ask, { reason: reason.trim(), ...(ask === 'confirm' && { amount: amountOf(amount) }) })}
          />
          <Button kind="plain" icon="arrow-left" label={tr('common.back')} onPress={() => setAsk(null)} />
        </View>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {office && h.status === 'waiting' && (
            <>
              <Button kind="lane" icon="check" label={tr('cash.gotAll', { amount: money(h.amount) })} busy={save.busy} style={{ flexGrow: 1 }} onPress={() => void act('confirm')} />
              <Button kind="plain" label={tr('cash.otherAmount')} style={{ flexGrow: 1 }} onPress={() => setAsk('confirm')} />
              <Button kind="danger" label={tr('cash.do.reject')} style={{ flexGrow: 1 }} onPress={() => setAsk('reject')} />
            </>
          )}
          {office && h.status === 'confirmed' && !!h.objection && <Button kind="lane" label={tr('cash.do.settle')} style={{ flexGrow: 1 }} onPress={() => setAsk('settle')} />}
          {office && h.status === 'confirmed' && <Button kind="plain" icon="undo" label={tr('cash.do.void')} style={{ flexGrow: 1 }} onPress={() => setAsk('void')} />}
          {!office && h.status === 'waiting' && <Button kind="plain" icon="undo" label={tr('cash.withdraw')} busy={save.busy} style={{ flexGrow: 1 }} onPress={() => confirm(tr('cash.withdrawAsk'), 'cash.withdraw', () => void act('withdraw'))} />}
          {!office && h.status === 'confirmed' && !h.objection && <Button kind="plain" icon="alert-circle-outline" label={tr('cash.do.object')} style={{ flexGrow: 1 }} onPress={() => setAsk('object')} />}
        </View>
      )}
      {!!save.error && !save.field('amount') && !save.field('reason') && <Notice tone="bad" text={save.error instanceof ApiError && save.error.status === 409 ? tr('cash.over') : errorText(save.error)} />}
    </View>
  );
}
