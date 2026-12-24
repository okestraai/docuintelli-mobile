import { router } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { hrefForTap, openTap, resetTapsForTests, setTapGate } from './pushTaps';
import { setupNotificationListeners } from './pushNotifications';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponse: jest.fn(() => null),
  clearLastNotificationResponse: jest.fn(),
}));
jest.mock('expo-device', () => ({ isDevice: true }));
jest.mock('expo-constants', () => ({ expoConfig: {} }));
// jest.mock factories can't use import, so the library's own mock is loaded with require.
// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../lib/config', () => ({ API_BASE: 'https://api.test' }));
jest.mock('../lib/auth', () => ({ auth: { getSession: jest.fn() } }));

const tap = (identifier: string, data: Record<string, unknown>) =>
  ({ actionIdentifier: 'default', notification: { date: 0, request: { identifier, content: { data } } } }) as unknown as Notifications.NotificationResponse;
const doc = { pathname: '/document/[id]', params: { id: 'doc-1' } };

beforeEach(() => {
  jest.clearAllMocks();
  resetTapsForTests();
});

describe('a tapped phone alert', () => {
  it('opens the document of the alert that started the app, after the first screen shows', () => {
    jest.mocked(Notifications.getLastNotificationResponse).mockReturnValueOnce(tap('a', { documentId: 'doc-1' }));
    setupNotificationListeners();
    expect(router.push).not.toHaveBeenCalled();
    setTapGate('open');
    expect(router.push).toHaveBeenCalledWith(doc);
    expect(Notifications.clearLastNotificationResponse).toHaveBeenCalled();
  });

  it('opens once when the same tap is reported twice', () => {
    openTap(tap('b', { documentId: 'doc-1' }));
    openTap(tap('b', { documentId: 'doc-1' }));
    setTapGate('open');
    setTapGate('open');
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  it('opens straight away when the app is already running', () => {
    setTapGate('open');
    openTap(tap('c', { type: 'billing_payment_failed' }));
    expect(router.push).toHaveBeenCalledWith('/billing');
  });

  it('is dropped when nobody is signed in', () => {
    openTap(tap('d', { documentId: 'doc-1' }));
    setTapGate('signed-out');
    setTapGate('open');
    expect(router.push).not.toHaveBeenCalled();
  });

  it('uses the document first, then the type, then the route', () => {
    expect(hrefForTap({ documentId: 'doc-1', type: 'engagement_digest' })).toEqual(doc);
    expect(hrefForTap({ type: 'engagement_digest', route: '/vault' })).toBe('/audit');
    expect(hrefForTap({ type: 'something_new', route: '/vault' })).toBe('/vault');
    expect(hrefForTap({ type: 'something_new' })).toBeNull();
    expect(hrefForTap(null)).toBeNull();
  });
});
