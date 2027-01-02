/**
 * Repair a bank connection that stopped working, on Plaid's hosted page.
 * The connection stays the same, so there is no new account to pick and nothing to exchange.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { confirmReconnected, createReconnectLink } from '../lib/financialApi';

interface Options {
  onReconnected: () => void;
  onFailed: (message: string) => void;
}

export function useBankReconnect({ onReconnected, onFailed }: Options) {
  /** The bank being repaired, from the tap until the server has checked it. */
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  /** Address for the in-app browser; null while it is closed, and always null on web. */
  const [browserUrl, setBrowserUrl] = useState<string | null>(null);
  const itemRef = useRef<string | null>(null);
  const popupTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopWatchingPopup = () => {
    if (popupTimer.current) clearInterval(popupTimer.current);
    popupTimer.current = null;
  };
  useEffect(() => stopWatchingPopup, []);

  /**
   * The bank's page has gone, finished or not. The server asks Plaid which it was, so closing it
   * early is never taken for a repair. The in-app browser reports twice; only the first counts.
   */
  const handleClosed = useCallback(async () => {
    const itemId = itemRef.current;
    if (!itemId) return;
    itemRef.current = null;
    setBrowserUrl(null);
    try {
      await confirmReconnected(itemId);
      onReconnected();
    } catch (err) {
      onFailed(err instanceof Error ? err.message : 'Failed to reconnect');
    } finally {
      setBusyItemId(null);
    }
  }, [onReconnected, onFailed]);

  const start = useCallback(async (itemId: string) => {
    if (itemRef.current) return;
    itemRef.current = itemId;
    setBusyItemId(itemId);
    // A popup opened after the request would be blocked, so on web it opens empty first.
    const popup = Platform.OS === 'web' ? window.open('', 'plaid_reconnect', 'width=520,height=700') : null;
    try {
      if (Platform.OS === 'web' && !popup) throw new Error('Popup was blocked. Please allow popups for this site.');
      const url = await createReconnectLink(itemId);
      if (!popup) {
        setBrowserUrl(url);
        return;
      }
      popup.location.href = url;
      popupTimer.current = setInterval(() => {
        if (!popup.closed) return;
        stopWatchingPopup();
        void handleClosed();
      }, 500);
    } catch (err) {
      popup?.close();
      itemRef.current = null;
      setBusyItemId(null);
      onFailed(err instanceof Error ? err.message : 'Failed to start reconnecting');
    }
  }, [handleClosed, onFailed]);

  return { start, busyItemId, browserUrl, handleClosed };
}
