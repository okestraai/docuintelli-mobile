// Picks and reads documents for "Explain this"; the server decides the type from the bytes.
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { Image } from 'react-native';
import type { SharedFile, SharedImage } from './shareIntake';
import type { PickedScreenshot } from './screenshotPicker';

// What the picker offers; anything else shared in is still sent and the server explains a refusal.
const PICKER_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/rtf',
  'text/rtf',
  'text/plain',
  'text/markdown',
  'text/html',
];

export async function pickExplainFile(): Promise<SharedFile | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: PICKER_TYPES, copyToCacheDirectory: true, multiple: false });
  const asset = !result.canceled ? result.assets[0] : undefined;
  if (!asset) return null;
  return { uri: asset.uri, name: asset.name, mimeType: asset.mimeType ?? '', size: asset.size ?? null };
}

/** The file's bytes as base64, or null when it is larger than the API allows. */
export async function readFileBase64(file: SharedFile, maxBytes: number): Promise<string | null> {
  const size = file.size ?? (await FileSystem.getInfoAsync(file.uri).then((i) => (i.exists ? i.size : null)).catch(() => null));
  if (size !== null && size > maxBytes) return null;
  return FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
}

/** Shared images as screenshots, measuring any whose size the share did not give. */
export async function sharedImagesToScreenshots(images: SharedImage[]): Promise<PickedScreenshot[]> {
  return Promise.all(
    images.map(async (img) => {
      if (img.width > 0 && img.height > 0) return { uri: img.uri, width: img.width, height: img.height, takenAt: null };
      const size = await new Promise<{ width: number; height: number }>((resolve) =>
        Image.getSize(img.uri, (width, height) => resolve({ width, height }), () => resolve({ width: 0, height: 0 })),
      );
      return { uri: img.uri, ...size, takenAt: null };
    }),
  );
}
