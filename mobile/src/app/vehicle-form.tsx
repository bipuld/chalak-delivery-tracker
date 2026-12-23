import { Stack, useLocalSearchParams } from 'expo-router';
import { goBack } from '@/lib/back';
import { useState } from 'react';

import { Form, useSave } from '@/components/Form';
import { Choice, Field, Toggle, vehicleIcon } from '@/components/ui';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { cache, useVehicles } from '@/lib/queries';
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
  const [plate, setPlate] = useState(vehicle?.plate ?? '');
  const [kind, setKind] = useState<VehicleKind>(vehicle?.kind ?? 'bike');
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
      <Field label={tr('team.plate')} value={plate} onChangeText={setPlate} error={save.field('plate')} autoCapitalize="characters" autoCorrect={false} placeholder="BA 2 PA 1234" />
      <Choice value={kind} onChange={setKind} options={(Object.keys(vehicleIcon) as VehicleKind[]).map((k) => ({ value: k, label: tr(`kind.${k}`), icon: vehicleIcon[k] }))} />
      {vehicle && <Toggle label={tr('team.vehicleActive')} value={active} onChange={setActive} />}
    </Form>
  );
}
