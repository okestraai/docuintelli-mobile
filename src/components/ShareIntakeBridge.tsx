// Catches content shared from another app and opens Explain with it, after sign-in if needed.
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { router } from 'expo-router';
import { useShareIntentContext } from 'expo-share-intent';
import { useAuthStore } from '../store/authStore';
import { useAppStore } from '../store/appStore';
import { pendingFromShare } from '../lib/shareIntake';
import { useShareQueue } from '../lib/shareQueue';
import { getScreenReaderConfig } from '../lib/screenReadsApi';
import { setShareEntryEnabled } from '../../modules/share-entry';

const EXPLAIN_ROUTE = '/explain/new';

const shareModule = requireOptionalNativeModule<{ pendingShareUrl?: () => string | null; getShareIntent: (url: string) => Promise<void> }>('ExpoShareIntentModule');

/** Asks the iOS module to replay a share the extension saved but could not open the app for (I-6). */
function replaySavedShare() {
  const url = shareModule?.pendingShareUrl?.();
  if (url) shareModule?.getShareIntent(url).catch(() => undefined);
}

export default function ShareIntakeBridge() {
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  const initialized = useAuthStore((s) => s.initialized);
  const signedIn = useAuthStore((s) => Boolean(s.session));

  // The share this bridge last opened, so a replayed copy of it doesn't open Explain twice.
  const lastOpened = useRef<{ id: string; at: number } | null>(null);

  useEffect(() => {
    useShareQueue.getState().load();
  }, []);

  // A normal hand-off clears the saved share first, so this only finds one when opening the app failed.
  useEffect(() => {
    if (Platform.OS !== 'ios') return undefined;
    let timer = setTimeout(replaySavedShare, 1500);
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      clearTimeout(timer);
      timer = setTimeout(replaySavedShare, 1500);
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, []);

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
    useShareQueue.getState().add(share).then((item) => {
      // On Android an open Explain read keeps going and shows how many more are waiting (A-5); an iOS share link has already left it.
      const opened = lastOpened.current;
      const busy = Platform.OS === 'android' && useShareQueue.getState().activeId;
      if (busy || (opened?.id === item.id && Date.now() - opened.at < 10_000)) return;
      lastOpened.current = { id: item.id, at: Date.now() };
      if (useAuthStore.getState().session) {
        // Let the root redirect settle first, or the push lands under it.
        setTimeout(() => router.push({ pathname: EXPLAIN_ROUTE, params: { share: item.id } }), 300);
      } else {
        useAppStore.getState().setPendingRedirect(EXPLAIN_ROUTE, { share: item.id });
      }
    });
  }, [hasShareIntent, initialized, shareIntent, resetShareIntent]);

  return null;
}
