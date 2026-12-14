import { create } from 'zustand';
import { Alert } from 'react-native';
import { removedMessage, useShareQueue } from '../lib/shareQueue';
import { forgetScreenReaderConfig } from '../lib/screenReadsApi';
import { takeCaptureResult } from '../../modules/screen-capture';
import type { AuthSession, AuthUser } from '../lib/auth';
import { auth } from '../lib/auth';

interface AuthState {
  user: AuthUser | null;
  session: AuthSession | null;
  initialized: boolean;
  loading: boolean;

  setSession: (session: AuthSession | null) => void;
  initialize: () => Promise<void>;
  signOut: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  session: null,
  initialized: false,
  loading: true,

  setSession: (session) => {
    set({ session, user: session?.user ?? null, loading: false });
  },

  initialize: async () => {
    try {
      const {
        data: { session },
      } = await auth.getSession();
      set({ session, user: session?.user ?? null, initialized: true, loading: false });
    } catch {
      set({ session: null, user: null, initialized: true, loading: false });
    }
  },

  signOut: async () => {
    await auth.signOut();
    set({ session: null, user: null });
    // Shares waiting to be read leave with the account (S-3, A-12).
    const queue = useShareQueue.getState();
    await forgetScreenReaderConfig();
    // A finished screen capture not yet opened counts as a pending share too.
    const captured = takeCaptureResult() ? 1 : 0;
    const removed = (await queue.clear()) + captured;
    if (removed > 0) Alert.alert('', removedMessage(removed, queue.removedCopy));
  },
}));
