import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { useSave } from '@/components/Form';
import { Button, Notice, Text, errorText, useStyles } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { pickText } from '@/lib/pickText';
import { cache } from '@/lib/queries';
import { useColors } from '@/lib/theme';

export default function ImportScreen() {
  const color = useColors();
  const styles = useStyles();
  const tr = useT();
  const save = useSave();
  const [csv, setCsv] = useState('');
  const [count, setCount] = useState(0);
  const send = (text: string, check_only: boolean) =>
    api<{ count: number }>('/api/deliveries/import/', { method: 'POST', body: { csv: text, check_only } });

  const pick = () =>
    save.run(async () => {
      const text = await pickText();
      if (text == null) return;
      setCount(0);
      setCount((await send(text, true)).count);
      setCsv(text);
    });
  const add = () =>
    save.run(async () => {
      await send(csv, false);
      void cache.invalidateQueries();
      router.back();
    });

  const rows = save.error instanceof ApiError ? (save.error.body.errors as { row: number; message: string }[] | undefined) : undefined;
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text tint={color.soft}>{tr('import.intro')}</Text>
      <Button kind={count ? 'plain' : 'main'} icon="file-delimited-outline" label={tr('import.pick')} busy={save.busy && !count} onPress={pick} />
      {rows ? (
        <View style={{ gap: 8 }}>
          <Notice tone="bad" text={tr('import.fix')} />
          {rows.map((r) => <Text key={r.row} size="small">{tr('import.row', { n: r.row, text: r.message })}</Text>)}
        </View>
      ) : (
        !!save.error && <Notice tone="bad" text={errorText(save.error)} />
      )}
      {count > 0 && !save.error && (
        <>
          <Notice text={tr('import.ready', { n: count })} />
          <Button icon="plus" label={tr('import.go', { n: count })} busy={save.busy} onPress={add} />
        </>
      )}
    </ScrollView>
  );
}
