import { Chat } from '@/components/Chat';
import { useSession } from '@/lib/api';
import { useT } from '@/lib/i18n';

export default function DriverMessages() {
  const tr = useT();
  const user = useSession((s) => s.user);
  if (!user) return null;
  return <Chat driver={user.id} name={user.company_name || tr('chat.office')} offset={90} />;
}
