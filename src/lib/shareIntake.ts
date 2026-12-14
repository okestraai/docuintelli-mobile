// Turns what another app shared into one Explain input.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ShareIntent, ShareIntentFile } from 'expo-share-intent';

/** Android's text-selection entry marks its hand-off with this title, so the read is counted as "select". */
export const SELECT_MARKER = 'docuintelli:select';

/** How the content arrived: another app's share, Android text selection, or a live screen capture. */
export type ShareEntry = 'share' | 'select' | 'capture';

/** The iOS share extension's page script puts Safari's visible page text under this key. */
export const PAGE_TEXT_KEY = 'docuintelli_page_text';

export interface SharedImage {
  uri: string;
  width: number;
  height: number;
}

export interface SharedFile {
  uri: string;
  name: string;
  mimeType: string;
  size: number | null;
}

export type PendingShare =
  | { kind: 'text'; text: string; entry: ShareEntry }
  | { kind: 'link'; url: string; text?: string; pageText?: string; entry: ShareEntry }
  | { kind: 'images'; images: SharedImage[]; entry: ShareEntry; truncated: boolean }
  | { kind: 'file'; file: SharedFile; entry: ShareEntry }
  /** Text read on the phone from each captured screen; blocked counts screens an app kept blank. */
  | { kind: 'capture'; pages: string[]; blocked: number; entry: 'capture' }
  /** Several files, or files and images: the person picks one file or all the images (P-13). */
  | { kind: 'choice'; options: Array<Extract<PendingShare, { kind: 'file' | 'images' }>>; entry: ShareEntry };

const toUri = (path: string) => (/^[a-z]+:\/\//i.test(path) ? path : `file://${path}`);
const isImage = (f: ShareIntentFile) => /^image\//i.test(f.mimeType ?? '');

/** One input from a share: files or screenshots (a choice when there are several), then a link, then text. */
export function pendingFromShare(intent: ShareIntent | null | undefined, maxImages = Number.MAX_SAFE_INTEGER): PendingShare | null {
  if (!intent) return null;
  const entry: ShareEntry = intent.meta?.title === SELECT_MARKER ? 'select' : 'share';
  const files = (intent.files ?? []).filter((f) => f && f.path);

  const docs = files.filter((f) => !isImage(f)).map((d) => ({
    kind: 'file' as const,
    entry,
    file: { uri: toUri(d.path), name: d.fileName || 'document', mimeType: d.mimeType ?? '', size: d.size ?? null },
  }));
  const images = files.filter(isImage);
  const imageSet = images.length
    ? {
        kind: 'images' as const,
        entry,
        truncated: images.length > maxImages,
        images: images.slice(0, maxImages).map((f) => ({ uri: toUri(f.path), width: f.width ?? 0, height: f.height ?? 0 })),
      }
    : null;
  const options = imageSet ? [...docs, imageSet] : docs;
  if (options.length > 1) return { kind: 'choice', entry, options };
  if (options.length === 1) return options[0];

  const text = (intent.text ?? '').trim();
  const url = intent.webUrl?.trim();
  if (url) {
    const pageText = (intent.meta as Record<string, unknown> | undefined)?.[PAGE_TEXT_KEY];
    const link: PendingShare = { kind: 'link', url, entry };
    if (text && text !== url) link.text = text;
    if (typeof pageText === 'string' && pageText.trim()) link.pageText = pageText;
    return link;
  }
  if (text) return { kind: 'text', text, entry };
  return null;
}

const EXPLAINER_KEY = 'explain.shareExplainerSeen';

/** Whether the one-time explainer before the first share has been accepted on this device. */
export async function shareExplainerSeen(): Promise<boolean> {
  return (await AsyncStorage.getItem(EXPLAINER_KEY).catch(() => null)) === '1';
}

export async function markShareExplainerSeen(): Promise<void> {
  await AsyncStorage.setItem(EXPLAINER_KEY, '1').catch(() => {});
}

const TIP_KEY = 'explain.shareTipSeen';

/** Whether the iOS tip on finding DocuIntelli in the share menu has been dismissed (I-1). */
export async function shareTipSeen(): Promise<boolean> {
  return (await AsyncStorage.getItem(TIP_KEY).catch(() => null)) === '1';
}

export async function markShareTipSeen(): Promise<void> {
  await AsyncStorage.setItem(TIP_KEY, '1').catch(() => {});
}
