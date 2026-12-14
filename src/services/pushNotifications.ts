import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { Alert, Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { auth } from '../lib/auth';
import { API_BASE } from '../lib/config';
import Constants from 'expo-constants';

// Configure notification handling (skip on web — not supported)
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

let channelsReady = false;

// Android needs the channels before it can ask, so they are created before any prompt or token.
async function setUpChannels(): Promise<void> {
  if (Platform.OS !== 'android' || channelsReady) return;
  await Notifications.setNotificationChannelAsync('default', {
    name: 'Default',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#059669',
  });
  await Notifications.setNotificationChannelAsync('documents', {
    name: 'Document Alerts',
    description: 'Expiration reminders and document updates',
    importance: Notifications.AndroidImportance.HIGH,
  });
  await Notifications.setNotificationChannelAsync('billing', {
    name: 'Billing',
    description: 'Payment and subscription updates',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
  await Notifications.setNotificationChannelAsync('security', {
    name: 'Security Alerts',
    description: 'Login alerts and security notifications',
    importance: Notifications.AndroidImportance.HIGH,
  });
  await Notifications.setNotificationChannelAsync('stockpulse', {
    name: 'StockPulse Alerts',
    description: 'Stock score changes and trading alerts',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
  channelsReady = true;
}

// Sends this phone's push address to the server for the signed-in user.
async function sendToken(): Promise<string | null> {
  // Simulators and emulators can be asked, but have no push address.
  if (!Device.isDevice) return null;
  try {
    const projectId = Constants.expoConfig?.extra?.eas?.projectId;
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: projectId || undefined });
    const { data: { session } } = await auth.getSession();
    if (session) {
      await fetch(`${API_BASE}/api/user/push-token`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
    }
    return token;
  } catch (error) {
    console.error('Failed to get push token:', error);
    return null;
  }
}

export type NotificationPermission = 'granted' | 'ask' | 'blocked' | 'unsupported';

/** Whether notifications are on, can still be asked for, or are blocked until changed in the phone's settings. */
export async function notificationPermission(): Promise<NotificationPermission> {
  if (Platform.OS === 'web') return 'unsupported';
  const { status, canAskAgain } = await Notifications.getPermissionsAsync();
  if (status === 'granted') return 'granted';
  return canAskAgain ? 'ask' : 'blocked';
}

/** Registers this phone for push only if notifications are already allowed; never shows a prompt (G-A7). */
export async function registerIfAllowed(): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  await setUpChannels();
  if ((await notificationPermission()) !== 'granted') return null;
  return sendToken();
}

/** The moments the app may ask; each one asks at most once, except Settings where the person asked. */
export type NotificationMoment = 'slow_read' | 'reminder' | 'settings';

export type NotificationPromptCopy = { title: string; body: string; allow_label: string; later_label: string };

const DEFAULT_COPY: Record<Exclude<NotificationMoment, 'settings'>, NotificationPromptCopy> = {
  slow_read: {
    title: 'Get a notification when it is ready?',
    body: 'This one is taking a little longer. We can let you know when your explanation is ready, so you do not have to wait here.',
    allow_label: 'Notify me',
    later_label: 'Not now',
  },
  reminder: {
    title: 'Get reminders on this phone?',
    body: 'We will send a notification before the date, as well as showing it in the app.',
    allow_label: 'Turn on',
    later_label: 'Not now',
  },
};

const askedKey = (moment: NotificationMoment) => `notifications-asked-${moment}`;

const confirm = (copy: NotificationPromptCopy) =>
  new Promise<boolean>((resolve) =>
    Alert.alert(copy.title, copy.body, [
      { text: copy.later_label, style: 'cancel', onPress: () => resolve(false) },
      { text: copy.allow_label, onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) }),
  );

/**
 * Asks for notifications at a moment where they clearly help, with a short explanation before the phone's own prompt.
 * Returns whether notifications are now on.
 */
export async function askForNotifications(moment: NotificationMoment, copy?: NotificationPromptCopy): Promise<boolean> {
  const permission = await notificationPermission();
  if (permission === 'unsupported') return false;
  if (permission === 'granted') {
    await registerIfAllowed();
    return true;
  }
  if (permission === 'blocked') {
    // Only the person's own tap in Settings leads to the phone's settings; other moments stay quiet.
    if (moment === 'settings') await Linking.openSettings();
    return false;
  }
  if (moment !== 'settings') {
    if (await AsyncStorage.getItem(askedKey(moment))) return false;
    await AsyncStorage.setItem(askedKey(moment), new Date().toISOString());
    if (!(await confirm(copy ?? DEFAULT_COPY[moment]))) return false;
  }
  await setUpChannels();
  const { status } = await Notifications.requestPermissionsAsync();
  if (status !== 'granted') return false;
  await sendToken();
  return true;
}

export function setupNotificationListeners() {
  // Handle notification received while app is foregrounded
  const receivedSubscription = Notifications.addNotificationReceivedListener((notification) => {
    console.log('Notification received:', notification.request.content.title);
  });

  // Handle notification tap (app was in background or killed)
  const responseSubscription = Notifications.addNotificationResponseReceivedListener((response) => {
    const data = response.notification.request.content.data;
    const type = data?.type as string;

    // Route based on notification type, then data fields
    const typeRoutes: Record<string, string> = {
      esign_received: '/esign/sign-auth',
      esign_completed: '/esign/sign-auth',
      esign_declined: '/esign/sign-auth',
      esign_reminder: '/esign/sign-auth',
      emergency_invite: '/emergency-invite',
      emergency_request: '/shared-with-me',
      emergency_granted: '/shared-with-me',
      emergency_denied: '/shared-with-me',
      billing_trial_ending: '/billing',
      billing_payment_failed: '/billing',
      billing_plan_changed: '/billing',
      stockpulse_conviction: '/stockpulse',
      stockpulse_score_alert: '/stockpulse',
      stockpulse_simulator_pnl: '/stockpulse',
      stockpulse_backtest_done: '/stockpulse',
      life_event_milestone: '/life-events',
      cloud_import_done: '/(tabs)/vault',
      security_new_device: '/settings/devices',
      security_password_changed: '/settings/security',
      shared_doc_access: '/shared-with-me',
      engagement_digest: '/audit',
    };

    if (data?.documentId) {
      router.push({ pathname: '/document/[id]', params: { id: data.documentId as string } });
    } else if (type && typeRoutes[type]) {
      router.push(typeRoutes[type] as any);
    } else if (data?.route) {
      router.push(data.route as any);
    }
  });

  return () => {
    receivedSubscription.remove();
    responseSubscription.remove();
  };
}

export async function clearPushToken() {
  try {
    const { data: { session } } = await auth.getSession();
    if (session) {
      await fetch(`${API_BASE}/api/user/push-token`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
    }
  } catch (error) {
    console.error('Failed to clear push token:', error);
  }
}
