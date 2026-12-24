import { EmailGate, Gate } from '@/components/Gate';
import { AppTabs } from '@/components/tabs';

export default function DriverTabs() {
  return (
    <EmailGate><Gate><AppTabs
      tabs={[
        { name: 'today', title: 'nav.duty', icon: 'home-variant-outline', home: true },
        { name: 'messages', title: 'nav.messages', icon: 'message-text-outline', messages: true },
        { name: 'trips', title: 'nav.trips', icon: 'map-marker-path' },
      ]}
    /></Gate></EmailGate>
  );
}
