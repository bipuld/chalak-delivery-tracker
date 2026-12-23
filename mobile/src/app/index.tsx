import { router } from 'expo-router';
import { useEffect } from 'react';

import { useSession } from '@/lib/api';

/** Sends each person to their own start screen. */
export default function Index() {
  const role = useSession((s) => s.user?.role);
  useEffect(() => {
    // Signing in changes which screens exist. Wait one tick, or the router
    // ignores a move to a screen it has not added yet.
    const timer = setTimeout(() => router.replace(!role ? '/login' : role === 'driver' ? '/today' : '/overview'), 0);
    return () => clearTimeout(timer);
  }, [role]);
  return null;
}
