import { retryWhenBusy, addToScreenRead, createScreenRead, forgetScreenReaderConfig, getScreenRead, getScreenReaderConfig, listScreenReads, pollDelayMs, saveScreenRead, ScreenReadFailure, OFFLINE_MESSAGE } from './screenReadsApi';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('./config', () => ({ API_BASE: 'https://api.test' }));
jest.mock('./deviceId', () => ({ getDeviceId: jest.fn().mockResolvedValue('device-1') }));
jest.mock('./auth', () => ({
  auth: { getSession: jest.fn().mockResolvedValue({ data: { session: { access_token: 'jwt' } } }) },
}));

const respond = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  jest.spyOn(globalThis, 'fetch' as any).mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k: string) => headers[k] ?? null },
    json: async () => body,
  } as any);

afterEach(() => jest.restoreAllMocks());

describe('Explain this API client', () => {
  it('uses the last settings kept on the phone while offline, and forgets them on sign-out (N-1)', async () => {
    const config = { enabled: true, copy: { offline_waiting: 'Waiting' } };
    respond(200, { data: config, error: null, meta: {} });
    await expect(getScreenReaderConfig()).resolves.toEqual(config);
    await new Promise((r) => setTimeout(r, 0));
    jest.spyOn(globalThis, 'fetch' as any).mockRejectedValue(new TypeError('Network request failed'));
    await expect(getScreenReaderConfig()).resolves.toEqual(config);
    await forgetScreenReaderConfig();
    await expect(getScreenReaderConfig()).rejects.toMatchObject({ code: 'OFFLINE' });
  });

  it('creates a read with the idempotency key, device ID and source', async () => {
    const fetch = respond(202, { data: { id: 'r1', status: 'processing' }, error: null, meta: { existing: false } });
    await expect(createScreenRead({ text: 'Terms' }, 'app-key-12345')).resolves.toEqual({ id: 'r1', status: 'processing', existing: false });
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.test/api/v1/screen-reads');
    const headers = init.headers as Record<string, string>;
    expect(headers['Idempotency-Key']).toBe('app-key-12345');
    expect(headers['X-Device-ID']).toBe('device-1');
    expect(headers.Authorization).toBe('Bearer jwt');
    expect(JSON.parse(init.body as string)).toMatchObject({ text: 'Terms', source: { entry: 'paste', platform: expect.stringMatching(/ios|android|web/) } });
  });

  it('shows the API message and code for an SR error', async () => {
    respond(402, { data: null, error: { code: 'SR_QUOTA_EXCEEDED', message: "You've used all your reads.", retryable: false, details: { limit: 3, used: 3 } }, meta: {} });
    const err = await createScreenRead({ text: 'x' }).catch((e) => e);
    expect(err).toBeInstanceOf(ScreenReadFailure);
    expect(err).toMatchObject({ code: 'SR_QUOTA_EXCEEDED', status: 402, message: "You've used all your reads.", details: { limit: 3 } });
  });

  it('passes on Retry-After for a rate limit', async () => {
    respond(429, { data: null, error: { code: 'SR_RATE_LIMITED', message: 'Busy.', retryable: true } }, { 'Retry-After': '20' });
    await expect(createScreenRead({ text: 'x' })).rejects.toMatchObject({ code: 'SR_RATE_LIMITED', retryAfterSec: 20 });
  });

  it('reads the older { code, message } shape from shared middleware, such as the document limit', async () => {
    respond(403, { error: 'Document limit reached', code: 'DOCUMENT_LIMIT_EXCEEDED', message: 'You have reached your document limit.' });
    await expect(saveScreenRead('r1')).rejects.toMatchObject({ code: 'DOCUMENT_LIMIT_EXCEEDED', message: 'You have reached your document limit.' });
  });

  it('uses the offline message only when the API cannot be reached', async () => {
    jest.spyOn(globalThis, 'fetch' as any).mockRejectedValue(new TypeError('Network request failed'));
    await expect(getScreenRead('r1')).rejects.toMatchObject({ code: 'OFFLINE', message: OFFLINE_MESSAGE });
  });

  it('encodes the read id in the path', async () => {
    const fetch = respond(200, { data: { id: 'a/b', status: 'ready' }, error: null, meta: {} });
    await getScreenRead('a/b');
    expect((fetch.mock.calls[0] as [string])[0]).toBe('https://api.test/api/v1/screen-reads/a%2Fb');
  });
});

describe('addToScreenRead', () => {
  it('posts the added part to the read with its own key', async () => {
    const fetch = respond(202, { data: { id: 'r1', status: 'processing' }, error: null, meta: { existing: false } });
    await expect(addToScreenRead('r1', { text: 'The rest.' }, 'key-12345678')).resolves.toEqual({ id: 'r1', status: 'processing', existing: false });
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.test/api/v1/screen-reads/r1/additions');
    expect(JSON.parse(String(init.body))).toEqual({ text: 'The rest.' });
    expect((init.headers as Record<string, string>)['Idempotency-Key']).toBe('key-12345678');
  });
});

describe('plan limits and busy retries', () => {
  it('marks a plan-limit answer as needing an upgrade', async () => {
    respond(403, { error: 'Document limit reached', code: 'DOCUMENT_LIMIT_EXCEEDED', message: "You've reached your starter plan limit of 30 documents.", upgrade_required: true });
    await expect(addToScreenRead('r1', { text: 'x' })).rejects.toMatchObject({ code: 'DOCUMENT_LIMIT_EXCEEDED', upgradeRequired: true, message: expect.stringContaining('30 documents') });
  });

  it('waits out a rate limit, says how long, and tries again', async () => {
    const run = jest.fn()
      .mockRejectedValueOnce(new ScreenReadFailure('Busy. Trying again in a moment.', 'SR_RATE_LIMITED', 429, 20))
      .mockResolvedValueOnce('ok');
    const notes: string[] = [];
    const waits: number[] = [];
    await expect(retryWhenBusy(run, (m) => notes.push(m), async (ms) => { waits.push(ms); })).resolves.toBe('ok');
    expect(notes).toEqual(['Busy. Trying again in a moment. (20s)']);
    expect(waits).toEqual([20_000]);
  });

  it('does not retry other errors', async () => {
    const run = jest.fn().mockRejectedValue(new ScreenReadFailure('Nope', 'SR_VALIDATION', 400));
    await expect(retryWhenBusy(run, () => undefined, async () => undefined)).rejects.toMatchObject({ code: 'SR_VALIDATION' });
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('listScreenReads', () => {
  it('pages the history with the cursor the API returns', async () => {
    const fetch = respond(200, { data: [{ id: 'r2', status: 'ready', status_text: '2 red flags' }], error: null, meta: { next_cursor: 'abc=', limit: 20 } });
    await expect(listScreenReads(20, 'prev/cursor')).resolves.toEqual({ items: [{ id: 'r2', status: 'ready', status_text: '2 red flags' }], nextCursor: 'abc=' });
    expect((fetch.mock.calls[0] as [string])[0]).toBe('https://api.test/api/v1/screen-reads?limit=20&cursor=prev%2Fcursor');
  });
});

describe('pollDelayMs', () => {
  it('polls quickly at first and backs off to at most 8 seconds', () => {
    expect(pollDelayMs(0)).toBe(1500);
    expect(pollDelayMs(4)).toBe(3000);
    expect(pollDelayMs(40)).toBe(8000);
  });
});
