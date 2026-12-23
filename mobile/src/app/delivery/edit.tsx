import { useLocalSearchParams } from 'expo-router';

import { DeliveryForm } from '@/components/DeliveryForm';
import { Blank } from '@/components/ui';
import { useDelivery } from '@/lib/queries';

export default function EditDelivery() {
  const q = useDelivery(Number(useLocalSearchParams<{ id: string }>().id));
  if (!q.data || q.isPlaceholderData) return <Blank loading={q.isPending} error={q.error} onRetry={q.refetch} />;
  return <DeliveryForm old={q.data} />;
}
