// Catches content shared from another app and opens Explain with it, after sign-in if needed.
import { useEffect } from 'react';
import { router } from 'expo-router';
import { useShareIntentContext } from 'expo-share-intent';
import { useAuthStore } from '../store/authStore';
import { useAppStore } from '../store/appStore';
import { pendingFromShare, useShareStore } from '../lib/shareIntake';

const EXPLAIN_ROUTE = '/explain/new';

export default function ShareIntakeBridge() {
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  const initialized = useAuthStore((s) => s.initialized);

  useEffect(() => {
    if (!hasShareIntent || !initialized) return;
    const share = pendingFromShare(shareIntent);
    resetShareIntent();
    if (!share) return;
    useShareStore.getState().setPending(share);
    if (useAuthStore.getState().session) {
      // Let the root redirect settle first, or the push lands under it.
      setTimeout(() => router.push(EXPLAIN_ROUTE), 300);
    } else {
      useAppStore.getState().setPendingRedirect(EXPLAIN_ROUTE);
    }
  }, [hasShareIntent, initialized, shareIntent, resetShareIntent]);

  return null;
}
