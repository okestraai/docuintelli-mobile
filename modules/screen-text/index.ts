// On-device screenshot text; null where this build has no native module, so callers fall back to uploading.
import { requireOptionalNativeModule } from 'expo';

type ScreenTextNative = { recognize(uri: string): Promise<{ lines: string[]; confidence?: number }> };

const native = requireOptionalNativeModule<ScreenTextNative>('ScreenText');

export const screenTextAvailable = native !== null;

/** The screenshot's lines in reading order, or null when the device can't read it. */
export async function recognizeScreenText(uri: string): Promise<{ lines: string[]; confidence?: number } | null> {
  if (!native) return null;
  try {
    return await native.recognize(uri);
  } catch {
    return null;
  }
}
