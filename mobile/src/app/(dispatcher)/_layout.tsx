import { AppTabs } from '@/components/tabs';
import { Connected, useLive } from '@/lib/live';

export default function DispatcherTabs() {
  const connected = useLive();
  return (
    <Connected.Provider value={connected}>
      <AppTabs
        tabs={[
          { name: 'overview', title: 'nav.overview', icon: 'view-dashboard-outline' },
          { name: 'map', title: 'nav.map', icon: 'map-outline' },
          { name: 'deliveries', title: 'nav.deliveries', icon: 'package-variant-closed' },
          { name: 'team', title: 'nav.team', icon: 'account-group-outline' },
          { name: 'reports', title: 'nav.reports', icon: 'chart-bar' },
        ]}
      />
    </Connected.Provider>
  );
}
