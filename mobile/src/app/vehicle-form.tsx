import { Stack, useLocalSearchParams } from 'expo-router';
import { goBack } from '@/lib/back';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Form, useSave } from '@/components/Form';
import { Field, Text, Toggle } from '@/components/ui';
import { Vehicle as VehiclePicture } from '@/components/Vehicle';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { cache, useVehicles } from '@/lib/queries';
import { useRegion } from '@/lib/region';
import { useColors } from '@/lib/theme';
import type { Vehicle, VehicleKind } from '@/lib/types';

export default function VehicleForm() {
  const id = Number(useLocalSearchParams<{ id?: string }>().id ?? 0);
  const vehicle = useVehicles().data?.find((v) => v.id === id);
  if (id && !vehicle) return null;
  return <Inner vehicle={vehicle} />;
}

function Inner({ vehicle }: { vehicle?: Vehicle }) {
  const tr = useT();
  const save = useSave();
  const color = useColors();
  const here = useRegion();
  const kinds = here.vehicles.concat(vehicle && !here.vehicles.includes(vehicle.kind) ? [vehicle.kind] : []) as VehicleKind[];
  const [plate, setPlate] = useState(vehicle?.plate ?? '');
  const [kind, setKind] = useState<VehicleKind>(vehicle?.kind ?? kinds[0]);
  const [active, setActive] = useState(vehicle?.active ?? true);

  const go = () =>
    save.run(async () => {
      await api(vehicle ? `/api/vehicles/${vehicle.id}/` : '/api/vehicles/', {
        method: vehicle ? 'PATCH' : 'POST', body: { plate: plate.trim(), kind, active },
      });
      await cache.invalidateQueries({ queryKey: ['vehicles'] });
      goBack();
    });

  return (
    <Form save={save} label={tr('common.save')} onSave={go} ready={!!plate.trim()} fields={['plate']}>
      <Stack.Screen options={{ title: tr(vehicle ? 'team.editVehicle' : 'team.addVehicle') }} />
      <Field label={tr('team.plate')} value={plate} onChangeText={setPlate} error={save.field('plate')} autoCapitalize="characters" autoCorrect={false} placeholder={here.code === 'US' ? 'TX 4KR 218' : 'BA 2 PA 1234'} />
      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {kinds.map((k) => (
          <Pressable
            key={k} accessibilityRole="radio" accessibilityState={{ checked: k === kind }} accessibilityLabel={tr(`kind.${k}`)} onPress={() => setKind(k)}
            style={{ flexGrow: 1, flexBasis: 140, maxWidth: 220, height: 134, borderRadius: 26, padding: 14, overflow: 'hidden', backgroundColor: k === kind ? color.sign : color.card }}
          >
            <Text weight={700} tint={k === kind ? color.onSign : color.text}>{tr(`kind.${k}`)}</Text>
            <VehiclePicture kind={k} width={132} style={{ alignSelf: 'flex-end', marginRight: -8 }} />
          </Pressable>
        ))}
      </View>
      {vehicle && <Toggle label={tr('team.vehicleActive')} value={active} onChange={setActive} />}
    </Form>
  );
}
