// Android live screen capture (Phase 2); every call is a no-op where the build has no native module.
import { requireOptionalNativeModule } from 'expo';

export interface CaptureStatus {
  ready: boolean;
  explainerSeen: boolean;
  notificationsAllowed: boolean;
  capturing: boolean;
  canAddTile: boolean;
}

/** What one capture session left: each screen's text, and how many screens came back blank (blocked apps). */
export interface CaptureResult {
  pages: string[];
  blocked: number;
  at: number;
}

type ScreenCaptureNative = {
  status(): CaptureStatus;
  saveCopy(json: string): void;
  setExplainerSeen(): void;
  start(auto: boolean): boolean;
  takeResult(): string | null;
  setEnabled(enabled: boolean, label: string): boolean;
  requestAddTile(label: string): Promise<boolean>;
};

const native = requireOptionalNativeModule<ScreenCaptureNative>('ScreenCapture');

export const screenCaptureAvailable = native !== null;

export function captureStatus(): CaptureStatus | null {
  try {
    return native?.status() ?? null;
  } catch {
    return null;
  }
}

/** Keeps the server's wording on the phone, for the notification and tile when the app isn't open. */
export function saveCaptureCopy(copy: Record<string, string>): void {
  try {
    native?.saveCopy(JSON.stringify(copy));
  } catch {
    // The native side falls back to its own wording.
  }
}

export function markCaptureExplainerSeen(): void {
  try {
    native?.setExplainerSeen();
  } catch {
    // Seeing the explainer again is harmless.
  }
}

/** Asks Android for consent, then steps aside; auto captures the screen underneath straight away. */
export function startCapture(auto: boolean): boolean {
  try {
    return native?.start(auto) ?? false;
  } catch {
    return false;
  }
}

export function parseCaptureResult(json: string | null | undefined): CaptureResult | null {
  if (!json) return null;
  try {
    const raw = JSON.parse(json) as Partial<CaptureResult>;
    const pages = Array.isArray(raw.pages) ? raw.pages.filter((p): p is string => typeof p === 'string' && p.trim().length > 0) : [];
    const blocked = typeof raw.blocked === 'number' && raw.blocked > 0 ? raw.blocked : 0;
    if (pages.length === 0 && blocked === 0) return null;
    return { pages, blocked, at: typeof raw.at === 'number' ? raw.at : Date.now() };
  } catch {
    return null;
  }
}

/** The finished capture, once; null when there is none. */
export function takeCaptureResult(): CaptureResult | null {
  try {
    return parseCaptureResult(native?.takeResult());
  } catch {
    return null;
  }
}

export function setCaptureEnabled(enabled: boolean, label: string): void {
  try {
    native?.setEnabled(enabled, label);
  } catch {
    // A tile that can't be toggled still opens the explainer, which says Explain is off.
  }
}

/** Android 13+ asks the person to add the tile; false where it can't or they declined. */
export async function requestAddCaptureTile(label: string): Promise<boolean> {
  try {
    return (await native?.requestAddTile(label)) ?? false;
  } catch {
    return false;
  }
}
