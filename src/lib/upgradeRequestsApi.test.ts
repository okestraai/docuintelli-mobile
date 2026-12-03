import { getMyUpgradeRequest, premiumCardLines, sendUpgradeRequest, UpgradeRequestFailure } from './upgradeRequestsApi';

jest.mock('./config', () => ({ API_BASE: 'https://api.test' }));
jest.mock('./deviceId', () => ({ getDeviceId: jest.fn().mockResolvedValue('device-1') }));
jest.mock('expo-constants', () => ({ expoConfig: { version: '1.0.5' } }));
jest.mock('./auth', () => ({
  auth: { getSession: jest.fn().mockResolvedValue({ data: { session: { access_token: 'jwt' } } }) },
}));

const respond = (body: unknown, ok = true) =>
  jest.spyOn(globalThis, 'fetch' as any).mockResolvedValue({ ok, json: async () => body } as any);

afterEach(() => jest.restoreAllMocks());

describe('Premium requests from the app', () => {
  it('sends the form with the platform and app version, signed in', async () => {
    const fetch = respond({ success: true, request: { id: 'r1', status: 'new' } });
    await expect(sendUpgradeRequest({ name: 'Ada', email: 'a@b.co', phone: '', features: ['family'], message: '' })).resolves.toMatchObject({ id: 'r1' });
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.test/api/upgrade-requests');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer jwt');
    expect(JSON.parse(init.body as string)).toMatchObject({ name: 'Ada', features: ['family'], appVersion: '1.0.5', platform: expect.stringMatching(/ios|android|web/) });
  });

  it('passes on the open request when the server says one exists', async () => {
    respond({ error: 'open', code: 'REQUEST_ALREADY_OPEN', request: { id: 'r1', status: 'new' } }, false);
    const err = await sendUpgradeRequest({ name: 'A', email: 'a@b.co', phone: '', features: [], message: 'hi' }).catch((e) => e);
    expect(err).toBeInstanceOf(UpgradeRequestFailure);
    expect(err.code).toBe('REQUEST_ALREADY_OPEN');
    expect(err.request.id).toBe('r1');
  });

  it('reads the latest request, or null', async () => {
    respond({ success: true, request: null });
    await expect(getMyUpgradeRequest()).resolves.toBeNull();
  });
});

describe('premiumCardLines', () => {
  it('spells out family seats and devices on the Premium card', () => {
    const lines = premiumCardLines(5, 3, 5);
    expect(lines).toContain('Family sharing for up to 5 people');
    expect(lines).toContain('Use it on up to 3 devices (5 with family)');
    expect(lines).not.toContain('Family sharing');
    expect(lines[lines.length - 1]).toBe('Priority support');
  });
});
