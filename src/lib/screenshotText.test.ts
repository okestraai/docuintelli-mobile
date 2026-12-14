import { readShotsOnDevice } from './screenshotText';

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
