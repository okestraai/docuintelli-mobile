import { markShareExplainerSeen, PAGE_TEXT_KEY, pendingFromShare, SELECT_MARKER, shareExplainerSeen, useShareStore } from './shareIntake';
import type { ShareIntent, ShareIntentFile } from 'expo-share-intent';

const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: async (key: string) => mockStore.get(key) ?? null,
  setItem: async (key: string, value: string) => void mockStore.set(key, value),
}));

const intent = (over: Partial<ShareIntent>): ShareIntent => ({ files: null, type: null, webUrl: null, text: null, ...over });
const file = (over: Partial<ShareIntentFile>): ShareIntentFile => ({
  fileName: 'a', mimeType: 'image/png', path: '/tmp/a.png', size: 10, width: 800, height: 1600, duration: null, ...over,
});

describe('pendingFromShare', () => {
  it('reads plain shared text as text, and a bare link as a link', () => {
    expect(pendingFromShare(intent({ type: 'text', text: '  Fees are non-refundable.  ' }))).toEqual({ kind: 'text', text: 'Fees are non-refundable.', entry: 'share' });
    expect(pendingFromShare(intent({ type: 'weburl', text: 'https://gym.example/terms', webUrl: 'https://gym.example/terms' }))).toEqual({ kind: 'link', url: 'https://gym.example/terms', entry: 'share' });
  });

  it('keeps the words around a shared link, so a dead link still has something to read (P-4)', () => {
    expect(pendingFromShare(intent({ type: 'text', text: 'Gym terms — https://gym.example/terms', webUrl: 'https://gym.example/terms' }))).toEqual({
      kind: 'link', url: 'https://gym.example/terms', text: 'Gym terms — https://gym.example/terms', entry: 'share',
    });
  });

  it('marks text from the Android selection menu as select', () => {
    expect(pendingFromShare(intent({ type: 'text', text: 'Cancel within 30 days', meta: { title: SELECT_MARKER } }))?.entry).toBe('select');
  });

  it('reads a single document on its own, and makes file paths into URIs', () => {
    const share = pendingFromShare(intent({ type: 'file', files: [file({ fileName: 'Lease.pdf', mimeType: 'application/pdf', path: '/var/x/Lease.pdf', size: 2048 })] }));
    expect(share).toEqual({ kind: 'file', entry: 'share', file: { uri: 'file:///var/x/Lease.pdf', name: 'Lease.pdf', mimeType: 'application/pdf', size: 2048 } });
  });

  it('offers a choice for a mixed share: each document, then all the images as one (P-13)', () => {
    const pdf = file({ fileName: 'Lease.pdf', mimeType: 'application/pdf', path: '/var/x/Lease.pdf' });
    const doc = file({ fileName: 'Terms.docx', mimeType: 'application/msword', path: '/var/x/Terms.docx' });
    const share = pendingFromShare(intent({ type: 'file', files: [file({}), pdf, doc, file({ path: '/tmp/b.png' })] }));
    expect(share).toMatchObject({
      kind: 'choice',
      options: [
        { kind: 'file', file: { name: 'Lease.pdf' } },
        { kind: 'file', file: { name: 'Terms.docx' } },
        { kind: 'images', images: [{ uri: 'file:///tmp/a.png' }, { uri: 'file:///tmp/b.png' }] },
      ],
    });
  });

  it('turns shared images into screenshots in share order, cut at the limit', () => {
    const files = [1, 2, 3].map((n) => file({ path: `content://media/${n}` }));
    const share = pendingFromShare(intent({ type: 'media', files }), 2);
    expect(share).toMatchObject({ kind: 'images', truncated: true, images: [{ uri: 'content://media/1' }, { uri: 'content://media/2' }] });
  });

  it('ignores an empty share', () => {
    expect(pendingFromShare(intent({ text: '   ' }))).toBeNull();
    expect(pendingFromShare(null)).toBeNull();
  });
});

describe('useShareStore', () => {
  it('hands a share to the Explain screen only once', () => {
    useShareStore.getState().setPending({ kind: 'text', text: 'x', entry: 'share' });
    expect(useShareStore.getState().take()).toEqual({ kind: 'text', text: 'x', entry: 'share' });
    expect(useShareStore.getState().take()).toBeNull();
  });
});

test('the share explainer is remembered once seen', async () => {
  expect(await shareExplainerSeen()).toBe(false);
  await markShareExplainerSeen();
  expect(await shareExplainerSeen()).toBe(true);
});

test("keeps Safari's page text with a shared link", () => {
  const shared = pendingFromShare(intent({ webUrl: 'https://gym.example/terms', text: 'https://gym.example/terms', meta: { title: 'Terms', [PAGE_TEXT_KEY]: 'Your membership renews monthly.' } }));
  expect(shared).toEqual({ kind: 'link', url: 'https://gym.example/terms', pageText: 'Your membership renews monthly.', entry: 'share' });
});
