import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { useSave } from '@/components/Form';
import { Blank, Button, Choice, Notice, Section, Text, errorText, useStyles } from '@/components/ui';
import { request } from '@/lib/api';
import { shareCsv } from '@/lib/exportCsv';
import { digits, distance, isoDay, money, useLang, useT } from '@/lib/i18n';
import { useReport } from '@/lib/queries';
import { useWide } from '@/lib/wide';
import type { Report } from '@/lib/types';
import { useColors } from '@/lib/theme';

export default function Reports() {
  const color = useColors();
  const styles = useStyles();
  const tr = useT();
  const [days, setDays] = useState(7);
  const from = isoDay(days - 1);
  const to = isoDay();
  const { data, isPending, error, refetch } = useReport(from, to);
  const save = useSave();
  const wide = useWide();

  const exportCsv = () =>
    save.run(async () => {
      const r = await request(`/api/reports/csv/?from=${from}&to=${to}`);
      // text() drops the marker that lets Excel read Nepali, so put it back
      await shareCsv(`deliveries_${from}_${to}.csv`, '\ufeff' + (await r.text()).replace(/^\ufeff/, ''));
    });

  return (
    <ScrollView contentContainerStyle={wide ? styles.widePage : styles.page}>
      <Choice value={days} onChange={setDays} options={[7, 14, 30].map((n) => ({ value: n, label: tr('report.days', { n }) }))} />
      {!data ? (
        <Blank loading={isPending} error={error} onRetry={refetch} />
      ) : (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            <Total back={color.mint} label={tr('report.delivered')} value={digits(String(data.totals.delivered))} />
            <Total back={color.rose} label={tr('report.failed')} value={digits(String(data.totals.failed))} />
            <Total back={color.butter} label={tr('report.cash')} value={money(data.totals.cash)} />
            <Total back={color.sky} label={tr('report.distance')} value={distance(data.totals.distance_m)} />
          </View>
          <Section title={tr('report.byDay')}>
            {data.totals.delivered + data.totals.failed ? <Days days={data.days} /> : <Text tint={color.soft}>{tr('report.none')}</Text>}
          </Section>
          <Section title={tr('report.byDriver')}>
            <View style={{ backgroundColor: color.card, borderRadius: 28, overflow: 'hidden' }}>
              {data.drivers.map((d) => (
                <View key={d.id} style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 2, borderBottomWidth: 1, borderColor: color.line }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
                    <Text weight={600} style={{ flex: 1 }}>{d.name}</Text>
                    <Text weight={600}>{money(d.cash)}</Text>
                  </View>
                  <Text size="small" tint={color.soft}>
                    {`${tr('report.delivered')} ${digits(String(d.delivered))}, ${tr('report.failed')} ${digits(String(d.failed))}${d.flagged ? `, ${digits(String(d.flagged))} ${tr('report.flagged')}` : ''}`}
                  </Text>
                  <Text size="small" tint={color.soft}>
                    {`${distance(d.distance_m)}, ${tr('report.time', { h: digits((d.minutes / 60).toFixed(1)) })}`}
                  </Text>
                </View>
              ))}
            </View>
          </Section>
          {!!save.error && <Notice tone="bad" text={errorText(save.error)} />}
          <Button kind="plain" icon="file-export-outline" label={tr('report.export')} busy={save.busy} onPress={exportCsv} />
        </>
      )}
    </ScrollView>
  );
}

function Total({ label, value, back }: { label: string; value: string; back: string }) {
  const color = useColors();
  return (
    <View style={{ flexGrow: 1, flexBasis: useWide() ? 180 : 140, backgroundColor: back, borderRadius: 28, padding: 18, gap: 2 }}>
      <Text weight={800} tint={color.onTile} numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 30, lineHeight: 40, letterSpacing: -0.8 }}>{value}</Text>
      <Text size="small" weight={600} tint={color.onTile}>{label}</Text>
    </View>
  );
}

const HEIGHT = 130;

function Days({ days }: { days: Report['days'] }) {
  const color = useColors();
  const tr = useT();
  const lang = useLang((s) => s.lang);
  const top = Math.max(1, ...days.map((d) => d.delivered + d.failed));
  const few = days.length <= 7;
  const every = few ? 1 : Math.ceil(days.length / 6);
  const label = (iso: string) => {
    const date = new Date(`${iso}T12:00:00`);
    return date.toLocaleDateString(lang === 'ne' ? 'ne-NP' : lang === 'es' ? 'es' : 'en-GB', few ? { weekday: 'short' } : { day: 'numeric', month: 'short' });
  };
  return (
    <View style={{ backgroundColor: color.card, borderRadius: 28, padding: 16, gap: 12 }}>
      <View style={{ flexDirection: 'row', gap: 16 }}>
        <Legend tint={color.main} text={tr('report.delivered')} />
        <Legend tint={color.red} text={tr('report.failed')} />
      </View>
      <View style={{ flexDirection: 'row', gap: few ? 10 : 2 }}>
        {days.map((d, i) => (
          <View
            key={d.day} style={{ flex: 1 }} accessible
            accessibilityLabel={`${label(d.day)}: ${tr('report.delivered')} ${d.delivered}, ${tr('report.failed')} ${d.failed}`}
          >
            <View style={{ height: HEIGHT + 22, justifyContent: 'flex-end', gap: 2 }}>
              {few && d.delivered + d.failed > 0 && (
                <Text size="small" weight={600} style={{ textAlign: 'center' }}>{digits(String(d.delivered + d.failed))}</Text>
              )}
              {d.failed > 0 && <View style={{ height: (d.failed / top) * HEIGHT, backgroundColor: color.red, borderRadius: 2 }} />}
              {d.delivered > 0 && <View style={{ height: (d.delivered / top) * HEIGHT, backgroundColor: color.main, borderRadius: 2 }} />}
            </View>
            <View style={{ borderTopWidth: 1, borderColor: color.edge, height: 24, alignItems: 'center' }}>
              {i % every === 0 && (
                <Text numberOfLines={1} tint={color.soft} style={{ fontSize: 12, lineHeight: 22, width: 60, textAlign: 'center' }}>{label(d.day)}</Text>
              )}
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

function Legend({ tint, text }: { tint: string; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 12, height: 12, borderRadius: 2, backgroundColor: tint }} />
      <Text size="small">{text}</Text>
    </View>
  );
}
