// Android share-menu switch and back-to-sender; does nothing on iOS or builds without the module.
import { requireOptionalNativeModule } from 'expo';

type ShareEntryNative = { setEnabled(enabled: boolean, label: string): boolean; moveToBack(): boolean };

const native = requireOptionalNativeModule<ShareEntryNative>('ShareEntry');

/** Hides DocuIntelli from the share and selection menus while Explain is switched off; the label names the pinned share entry. */
export function setShareEntryEnabled(enabled: boolean, shortcutLabel = ''): void {
  try {
    native?.setEnabled(enabled, shortcutLabel);
  } catch {
    // A menu entry that can't be toggled is harmless; the Explain screen still explains why.
  }
}

/** Sends the app behind the one that shared into it; false where that isn't possible. */
export function moveToSharingApp(): boolean {
  try {
    return native?.moveToBack() ?? false;
  } catch {
    return false;
  }
}
