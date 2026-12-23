import { AppTabs } from '@/components/tabs';

export default function DriverTabs() {
  return (
    <AppTabs
      tabs={[
        { name: 'today', title: 'nav.duty', icon: 'steering' },
        { name: 'trips', title: 'nav.trips', icon: 'map-marker-path' },
      ]}
    />
  );
}
