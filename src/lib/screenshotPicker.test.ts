import { exifDate, orderScreenshots, resizeFor } from './screenshotPicker';

jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-image-manipulator', () => ({ manipulateAsync: jest.fn(), SaveFormat: { JPEG: 'jpeg' } }));

describe('screenshot order (P-11)', () => {
  it('reads EXIF capture dates', () => {
    expect(exifDate({ DateTimeOriginal: '2026:12:13 09:41:07' })).toBe('2026-12-13T09:41:07');
    expect(exifDate({})).toBeNull();
    expect(exifDate(null)).toBeNull();
  });

  it('sorts by capture time when every screenshot has one', () => {
    const shots = [{ takenAt: '2026-12-13T09:42:00', id: 'b' }, { takenAt: '2026-12-13T09:41:00', id: 'a' }];
    expect(orderScreenshots(shots).map((s) => s.id)).toEqual(['a', 'b']);
  });

  it('keeps the picked order when any capture time is missing', () => {
    const shots = [{ takenAt: '2026-12-13T09:42:00', id: 'b' }, { takenAt: null, id: 'a' }];
    expect(orderScreenshots(shots).map((s) => s.id)).toEqual(['b', 'a']);
  });
});

describe('resizeFor (P-10)', () => {
  it('shrinks the long edge to the limit, or leaves a small image alone', () => {
    expect(resizeFor(1179, 2556, 2048)).toEqual({ height: 2048 });
    expect(resizeFor(4032, 3024, 2048)).toEqual({ width: 2048 });
    expect(resizeFor(1000, 800, 2048)).toBeNull();
  });
});
