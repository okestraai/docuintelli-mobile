import { mayUploadScreenshots, readShotsOnDevice } from './screenshotText';

const shot = (uri: string) => ({ uri, width: 100, height: 200, takenAt: null });
const page = (n: number) => ({ lines: [`Clause ${n}: the plan renews monthly.`, ' ', 'Cancel any time.'] });

test('returns one text per screenshot, dropping blank lines', async () => {
  const texts = await readShotsOnDevice([shot('a'), shot('b')], async (uri) => page(uri === 'a' ? 1 : 2));
  expect(texts).toEqual(['Clause 1: the plan renews monthly.\nCancel any time.', 'Clause 2: the plan renews monthly.\nCancel any time.']);
});

test('falls back to uploading when the device has no reader, reads too little, or is unsure', async () => {
  expect(await readShotsOnDevice([shot('a')], async () => null)).toBeNull();
  expect(await readShotsOnDevice([shot('a'), shot('b')], async (uri) => (uri === 'a' ? page(1) : { lines: ['安全'] }))).toBeNull();
  expect(await readShotsOnDevice([shot('a')], async () => ({ ...page(1), confidence: 0.3 }))).toBeNull();
  expect(await readShotsOnDevice([], async () => page(1))).toBeNull();
});

describe('mayUploadScreenshots (P-15)', () => {
  const copy = { title: 't', message: 'm', allow_label: 'Allow', cancel_label: 'Not now', unreadable: 'u' };

  it('never uploads with the server switch off, and does not even ask', async () => {
    const ask = jest.fn();
    await expect(mayUploadScreenshots(copy, false, ask)).resolves.toBe(false);
    expect(ask).not.toHaveBeenCalled();
  });

  it('uploads with the switch on only when the person allows it', async () => {
    await expect(mayUploadScreenshots(copy, true, async () => true)).resolves.toBe(true);
    await expect(mayUploadScreenshots(copy, true, async () => false)).resolves.toBe(false);
  });

  it('keeps the old behaviour with a server that sends no consent wording', async () => {
    await expect(mayUploadScreenshots(undefined, false, jest.fn())).resolves.toBe(true);
  });
});
