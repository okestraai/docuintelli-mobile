// Catches content shared from another app and opens Explain with it, after sign-in if needed.
import { useEffect } from 'react';
import { router } from 'expo-router';
import { useShareIntentContext } from 'expo-share-intent';
import { useAuthStore } from '../store/authStore';
import { useAppStore } from '../store/appStore';
import { pendingFromShare, useShareStore } from '../lib/shareIntake';
import { getScreenReaderConfig } from '../lib/screenReadsApi';
import { setShareEntryEnabled } from '../../modules/share-entry';

const EXPLAIN_ROUTE = '/explain/new';

export default function ShareIntakeBridge() {
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  const initialized = useAuthStore((s) => s.initialized);
  const signedIn = useAuthStore((s) => Boolean(s.session));

  // Android drops the share and selection entries while Explain is switched off (A-13).
  useEffect(() => {
    if (!signedIn) return;
    getScreenReaderConfig()
      .then((config) => setShareEntryEnabled(config.enabled))
      .catch(() => undefined);
  }, [signedIn]);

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
