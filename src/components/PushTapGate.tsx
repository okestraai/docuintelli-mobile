// Tells the alert handler when the first real screen is showing. Renders nothing.
import { useEffect } from 'react';
import { usePathname } from 'expo-router';
import { useAuthStore } from '../store/authStore';
import { setTapGate } from '../services/pushTaps';

export default function PushTapGate() {
  const pathname = usePathname();
  const signedIn = useAuthStore((s) => Boolean(s.session));

  useEffect(() => {
    setTapGate(pathname === '/' ? 'starting' : signedIn ? 'open' : 'signed-out');
  }, [pathname, signedIn]);

  return null;
}
