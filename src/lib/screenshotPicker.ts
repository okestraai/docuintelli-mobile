// Picks screenshots from the photo library and shrinks them for the "Explain this" upload.
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';

export interface PickedScreenshot {
  uri: string;
  width: number;
  height: number;
  takenAt: string | null;
}

/** EXIF dates look like "2026:12:13 09:41:07"; this turns them into something sortable. */
export function exifDate(exif: Record<string, unknown> | null | undefined): string | null {
  const raw = exif?.DateTimeOriginal ?? exif?.DateTimeDigitized ?? exif?.DateTime;
  if (typeof raw !== 'string') return null;
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(raw);
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}` : null;
}

/** By capture time when every screenshot has one, otherwise in the order picked (P-11). */
export function orderScreenshots<T extends { takenAt: string | null }>(shots: T[]): T[] {
  if (shots.length < 2 || shots.some((s) => !s.takenAt)) return shots;
  return [...shots].sort((a, b) => (a.takenAt! < b.takenAt! ? -1 : a.takenAt! > b.takenAt! ? 1 : 0));
}

/** The resize that keeps the long edge at or under maxEdge, or none when it already fits. */
export function resizeFor(width: number, height: number, maxEdge: number): { width: number } | { height: number } | null {
  if (Math.max(width, height) <= maxEdge) return null;
  return width >= height ? { width: maxEdge } : { height: maxEdge };
}

export async function pickScreenshots(limit: number): Promise<PickedScreenshot[] | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: true,
    selectionLimit: limit,
    orderedSelection: true,
    exif: true,
    quality: 1,
  });
  if (result.canceled) return null;
  return orderScreenshots(result.assets.map((a) => ({ uri: a.uri, width: a.width, height: a.height, takenAt: exifDate(a.exif) })));
}

/** Converts each screenshot (HEIC included) to a JPEG no larger than maxEdge, as base64. */
export async function screenshotsToBase64(shots: PickedScreenshot[], maxEdge: number): Promise<string[]> {
  const out: string[] = [];
  for (const shot of shots) {
    const resize = resizeFor(shot.width, shot.height, maxEdge);
    const image = await manipulateAsync(shot.uri, resize ? [{ resize }] : [], { compress: 0.7, format: SaveFormat.JPEG, base64: true });
    if (image.base64) out.push(image.base64);
  }
  return out;
}
