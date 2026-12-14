import { Alert, Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';

// jest.mock factories can't use import, so the library's own mock is loaded with require.
// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn().mockResolvedValue(null),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn().mockResolvedValue({ data: 'ExponentPushToken[test]' }),
  addNotificationReceivedListener: jest.fn(),
  addNotificationResponseReceivedListener: jest.fn(),
  AndroidImportance: { MAX: 5, HIGH: 4, DEFAULT: 3 },
}));
jest.mock('expo-device', () => ({ isDevice: true }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('expo-constants', () => ({ expoConfig: { extra: { eas: { projectId: 'p' } } } }));
jest.mock('../lib/config', () => ({ API_BASE: 'https://api.test' }));
jest.mock('../lib/auth', () => ({
  auth: { getSession: jest.fn().mockResolvedValue({ data: { session: { access_token: 'tok' } } }) },
}));

// eslint-disable-next-line import/first
import { askForNotifications, registerIfAllowed } from './pushNotifications';

const perms = Notifications.getPermissionsAsync as jest.Mock;
const request = Notifications.requestPermissionsAsync as jest.Mock;
const fetchMock = jest.fn().mockResolvedValue({ ok: true });

// The explanation answers with the given button: index 0 is "Not now", 1 is the allow button.
const answer = (button: 0 | 1) =>
  jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => buttons?.[button]?.onPress?.());

beforeEach(async () => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
  await AsyncStorage.clear();
  global.fetch = fetchMock as unknown as typeof fetch;
});

describe('registerIfAllowed', () => {
  it('never shows a prompt when notifications are off', async () => {
    perms.mockResolvedValue({ status: 'undetermined', canAskAgain: true });
    expect(await registerIfAllowed()).toBeNull();
    expect(request).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the push address when already allowed', async () => {
    perms.mockResolvedValue({ status: 'granted', canAskAgain: true });
    expect(await registerIfAllowed()).toBe('ExponentPushToken[test]');
    expect(fetchMock).toHaveBeenCalledWith('https://api.test/api/user/push-token', expect.objectContaining({ method: 'POST' }));
  });
});

describe('askForNotifications', () => {
  it('explains first, then shows the phone prompt and registers', async () => {
    perms.mockResolvedValue({ status: 'undetermined', canAskAgain: true });
    request.mockResolvedValue({ status: 'granted' });
    const alert = answer(1);
    expect(await askForNotifications('slow_read')).toBe(true);
    expect(alert).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('skips the phone prompt when the person says Not now', async () => {
    perms.mockResolvedValue({ status: 'undetermined', canAskAgain: true });
    answer(0);
    expect(await askForNotifications('reminder')).toBe(false);
    expect(request).not.toHaveBeenCalled();
  });

  it('asks only once per moment', async () => {
    perms.mockResolvedValue({ status: 'undetermined', canAskAgain: true });
    const alert = answer(0);
    await askForNotifications('reminder');
    await askForNotifications('reminder');
    expect(alert).toHaveBeenCalledTimes(1);
    await askForNotifications('slow_read');
    expect(alert).toHaveBeenCalledTimes(2);
  });

  it('uses the copy it is given', async () => {
    perms.mockResolvedValue({ status: 'undetermined', canAskAgain: true });
    const alert = answer(0);
    await askForNotifications('slow_read', { title: 'From the API', body: 'b', allow_label: 'Yes', later_label: 'No' });
    expect(alert.mock.calls[0][0]).toBe('From the API');
  });

  it('stays quiet when blocked, except from Settings where it opens the phone settings', async () => {
    perms.mockResolvedValue({ status: 'denied', canAskAgain: false });
    const alert = jest.spyOn(Alert, 'alert');
    const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    expect(await askForNotifications('slow_read')).toBe(false);
    expect(alert).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    await askForNotifications('settings');
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('goes straight to the phone prompt from Settings, every time', async () => {
    perms.mockResolvedValue({ status: 'undetermined', canAskAgain: true });
    request.mockResolvedValue({ status: 'denied' });
    const alert = jest.spyOn(Alert, 'alert');
    await askForNotifications('settings');
    await askForNotifications('settings');
    expect(alert).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('only registers when already allowed', async () => {
    perms.mockResolvedValue({ status: 'granted', canAskAgain: true });
    const alert = jest.spyOn(Alert, 'alert');
    expect(await askForNotifications('reminder')).toBe(true);
    expect(alert).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });
});
