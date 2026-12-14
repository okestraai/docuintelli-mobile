import { MANIFEST_VERSION, SHARE_TTL_MS, isExpired, parseManifest, remapUris, removedMessage, shareKey, useShareQueue } from './shareQueue';
import type { PendingShare } from './shareIntake';

const mockFiles = new Map<string, string>();
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///docs/',
  makeDirectoryAsync: async () => undefined,
  copyAsync: async ({ from, to }: { from: string; to: string }) => void mockFiles.set(to, mockFiles.get(from) ?? 'bytes'),
  writeAsStringAsync: async (uri: string, data: string) => void mockFiles.set(uri, data),
  readAsStringAsync: async (uri: string) => {
    if (!mockFiles.has(uri)) throw new Error('missing');
    return mockFiles.get(uri);
  },
  readDirectoryAsync: async (dir: string) => [
    ...new Set([...mockFiles.keys()].filter((k) => k.startsWith(dir)).map((k) => k.slice(dir.length).split('/')[0])),
  ],
  deleteAsync: async (uri: string) => {
    for (const k of [...mockFiles.keys()]) if (k === uri || k.startsWith(uri.endsWith('/') ? uri : `${uri}/`)) mockFiles.delete(k);
  },
}));

const text: PendingShare = { kind: 'text', text: 'Your plan renews every year.', entry: 'share' };
const pdf: PendingShare = { kind: 'file', entry: 'share', file: { uri: 'file:///cache/Lease.pdf', name: 'Lease.pdf', mimeType: 'application/pdf', size: 2048 } };

beforeEach(() => {
  mockFiles.clear();
  useShareQueue.setState({ items: [], loaded: false, activeId: null, removedCopy: null });
});

describe('shareKey', () => {
  it('is the same for the same content wherever its copy sits, and differs for other content (P-14)', () => {
    const moved = remapUris(pdf, () => 'file:///docs/shares/x/0-Lease.pdf');
    expect(shareKey(moved)).toBe(shareKey(pdf));
    expect(shareKey(text)).not.toBe(shareKey({ ...text, text: 'Something else.' }));
  });

  it('merges a screen capture delivered twice but not two different ones', () => {
    const capture = { kind: 'capture' as const, pages: ['Terms', 'More terms'], blocked: 0, entry: 'capture' as const };
    expect(shareKey({ ...capture })).toBe(shareKey(capture));
    expect(shareKey({ ...capture, pages: ['Terms'] })).not.toBe(shareKey(capture));
  });
});

describe('parseManifest', () => {
  it('reads this version and older ones, and refuses newer or broken ones (A-11)', () => {
    const item = { id: 'a', receivedAt: 1, key: 'k', share: text };
    expect(parseManifest(JSON.stringify({ version: MANIFEST_VERSION, ...item }))).toEqual(item);
    expect(parseManifest(JSON.stringify({ version: 0, id: 'a', receivedAt: 1, share: text }))?.key).toBe(shareKey(text));
    expect(parseManifest(JSON.stringify({ version: MANIFEST_VERSION + 1, ...item }))).toBeNull();
    expect(parseManifest('{not json')).toBeNull();
  });
});

test('a share expires after 24 hours', () => {
  expect(isExpired({ id: 'a', receivedAt: 0, key: 'k', share: text }, SHARE_TTL_MS)).toBe(false);
  expect(isExpired({ id: 'a', receivedAt: 0, key: 'k', share: text }, SHARE_TTL_MS + 1)).toBe(true);
});

describe('useShareQueue', () => {
  it('keeps shares in arrival order on disk, with their files copied in, and merges a repeat (A-5)', async () => {
    mockFiles.set('file:///cache/Lease.pdf', 'pdf-bytes');
    const first = await useShareQueue.getState().add(pdf);
    const second = await useShareQueue.getState().add(text);
    const again = await useShareQueue.getState().add(pdf);
    expect(again.id).toBe(first.id);
    expect(useShareQueue.getState().items.map((i) => i.id)).toEqual([first.id, second.id]);
    const copied = first.share.kind === 'file' ? first.share.file.uri : '';
    expect(copied).toMatch(/^file:\/\/\/docs\/shares\/.+Lease\.pdf$/);
    expect(mockFiles.get(copied)).toBe('pdf-bytes');
  });

  it('merges the same share arriving twice at once, before the queue has loaded', async () => {
    const [a, b] = await Promise.all([useShareQueue.getState().add(text), useShareQueue.getState().add(text), useShareQueue.getState().load()]);
    expect(a.id).toBe(b.id);
    expect(useShareQueue.getState().items).toHaveLength(1);
    expect([...mockFiles.keys()].filter((k) => k.endsWith('manifest.json'))).toHaveLength(1);
  });

  it('finds waiting shares again after a restart and drops expired ones', async () => {
    const kept = await useShareQueue.getState().add(text);
    const old = await useShareQueue.getState().add(pdf);
    const oldManifest = `file:///docs/shares/${old.id}/manifest.json`;
    mockFiles.set(oldManifest, JSON.stringify({ version: MANIFEST_VERSION, ...old, receivedAt: Date.now() - SHARE_TTL_MS - 1 }));
    useShareQueue.setState({ items: [], loaded: false });
    await useShareQueue.getState().load();
    expect(useShareQueue.getState().items.map((i) => i.id)).toEqual([kept.id]);
    expect(mockFiles.has(oldManifest)).toBe(false);
  });

  it('forgets a share once read, and sign-out removes the rest and counts them (S-3)', async () => {
    const a = await useShareQueue.getState().add(text);
    await useShareQueue.getState().add(pdf);
    await useShareQueue.getState().done(a.id);
    expect(useShareQueue.getState().items).toHaveLength(1);
    expect(await useShareQueue.getState().clear()).toBe(1);
    expect(useShareQueue.getState().items).toEqual([]);
    expect([...mockFiles.keys()].some((k) => k.includes('/shares/'))).toBe(false);
  });
});

test('the sign-out notice uses the API wording, with a fallback (A-12)', () => {
  const copy = { removed: '{n} pending shared documents were removed.', removed_one: '1 pending shared document was removed.' };
  expect(removedMessage(1, copy)).toBe('1 pending shared document was removed.');
  expect(removedMessage(3, copy)).toBe('3 pending shared documents were removed.');
  expect(removedMessage(2, null)).toBe('2 pending shared documents were removed.');
});
