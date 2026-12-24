import { EmailGate } from '@/components/Gate';
import { AppTabs } from '@/components/tabs';

export default function DispatcherTabs() {
  return (
    <EmailGate><AppTabs
      tabs={[
        { name: 'overview', title: 'nav.overview', icon: 'home-variant-outline', home: true },
        { name: 'map', title: 'nav.map', icon: 'map-outline' },
        { name: 'deliveries', title: 'nav.deliveries', icon: 'package-variant-closed' },
        { name: 'inbox', title: 'nav.messages', icon: 'message-text-outline', messages: true },
        { name: 'team', title: 'nav.team', icon: 'account-group-outline' },
        { name: 'reports', title: 'nav.reports', icon: 'chart-bar' },
      ]}
    /></EmailGate>
  );
}
