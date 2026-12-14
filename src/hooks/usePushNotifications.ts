import { useState, useEffect, useRef } from 'react';
import * as Notifications from 'expo-notifications';
import {
  registerIfAllowed,
  setupNotificationListeners,
} from '../services/pushNotifications';

/** Registers for push after sign-in if already allowed; asking happens at moments where it helps (G-A7). */
export function usePushNotifications(signedIn: boolean) {
  const [expoPushToken, setExpoPushToken] = useState<string | null>(null);
  const [notification, setNotification] = useState<Notifications.Notification | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!signedIn) return;
    registerIfAllowed().then(setExpoPushToken);
  }, [signedIn]);

  useEffect(() => {
    cleanupRef.current = setupNotificationListeners();

    // Foreground notification listener for state
    const subscription = Notifications.addNotificationReceivedListener((notif) => {
      setNotification(notif);
    });

    return () => {
      subscription.remove();
      cleanupRef.current?.();
    };
  }, []);

  return { expoPushToken, notification };
}
