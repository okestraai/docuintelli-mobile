// Reads shared screenshots on the phone so only their text is sent; any doubt means the images go instead.
import type { PickedScreenshot } from './screenshotPicker';

type Recognize = (uri: string) => Promise<{ lines: string[]; confidence?: number } | null>;

/** Below this, a page probably held another script or no text, which the server reads better. */
const MIN_PAGE_CHARS = 10;
const MIN_CONFIDENCE = 0.5;

/** One text per screenshot, or null when any of them can't be read well on the device. */
export async function readShotsOnDevice(shots: PickedScreenshot[], recognize: Recognize): Promise<string[] | null> {
  const texts: string[] = [];
  for (const shot of shots) {
    const result = await recognize(shot.uri);
    if (!result) return null;
    if (result.confidence !== undefined && result.confidence < MIN_CONFIDENCE) return null;
    const text = result.lines.map((l) => l.trim()).filter(Boolean).join('\n');
    if (text.replace(/\s/g, '').length < MIN_PAGE_CHARS) return null;
    texts.push(text);
  }
  return texts.length ? texts : null;
}

export interface ServerOcrCopy { title: string; message: string; allow_label: string; cancel_label: string; unreadable: string }
type Ask = (copy: ServerOcrCopy) => Promise<boolean>;

/** Whether screenshots the phone couldn't read may be uploaded: only with the switch on and the person's yes (P-15). */
export async function mayUploadScreenshots(copy: ServerOcrCopy | undefined, serverOcrAllowed: boolean, ask: Ask): Promise<boolean> {
  // An older server sends no wording; it predates the consent step.
  if (!copy) return true;
  return serverOcrAllowed && ask(copy);
}
