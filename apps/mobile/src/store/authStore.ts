import { create } from 'zustand';

/**
 * Minimal mobile auth store. Holds the current session's user id, which the core
 * reads via the configureCore getCurrentUserId seam. The web app uses its
 * globalStore for this; mobile keeps a tiny dedicated store (no MUI/theme).
 */
interface AuthState {
    userId: string;
    isAuthenticated: boolean;
    /** True while the user is choosing a new password after opening a reset link. */
    recovering: boolean;
    /** A backend change was saved; the running client still points at the old one until restart. */
    backendRestartRequired: boolean;
    setBackendRestartRequired: (value: boolean) => void;
    setSession: (userId: string | null) => void;
    setRecovering: (recovering: boolean) => void;
}

export const useAuthStore = create<AuthState>((set) => ({
    userId: '',
    isAuthenticated: false,
    recovering: false,
    backendRestartRequired: false,
    setBackendRestartRequired: (backendRestartRequired) => set({ backendRestartRequired }),
    setSession: (userId) =>
        set(userId ? { userId, isAuthenticated: true } : { userId: '', isAuthenticated: false, recovering: false }),
    setRecovering: (recovering) => set({ recovering }),
}));
