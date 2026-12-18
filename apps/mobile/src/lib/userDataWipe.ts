/**
 * Wipe logic for this device's copy of an account's data, kept free of React
 * Native imports so it can be unit tested with fake dependencies.
 */
export const LAST_USER_ID_KEY = 'simpletracker.lastUserId';

export interface WipeDeps {
    /** Core wipe: stops sync, empties the legend observables and Zustand stores, clears persistence and rejected writes. */
    clearLocalData: () => Promise<{ cleared: boolean }>;
    cancelNotifications: () => Promise<unknown>;
    storage: {
        getItem: (key: string) => Promise<string | null>;
        setItem: (key: string, value: string) => Promise<void>;
        removeItem: (key: string) => Promise<void>;
    };
}

/** Run on every sign-out, session end and user change. Never throws. */
export async function wipeUserData(deps: WipeDeps): Promise<{ cleared: boolean }> {
    let cleared = false;
    try {
        cleared = (await deps.clearLocalData()).cleared;
    } catch {
        cleared = false;
    }
    try {
        await deps.cancelNotifications();
    } catch {
        // Reminders for a signed-out account are best-effort to remove.
    }
    // Keep the last user id when the wipe failed, so the next sign-in as a
    // different account still retries it.
    if (cleared) await deps.storage.removeItem(LAST_USER_ID_KEY).catch(() => undefined);
    return { cleared };
}

/**
 * Called when a session for `userId` starts. Wipes first when this device last
 * held another account's data, then records the new owner.
 * A missing record (installs from before this existed) is treated as the same user.
 */
export async function adoptUser(userId: string, deps: WipeDeps): Promise<boolean> {
    const previous = await deps.storage.getItem(LAST_USER_ID_KEY).catch(() => null);
    const changed = !!previous && previous !== userId;
    if (changed) await wipeUserData(deps);
    await deps.storage.setItem(LAST_USER_ID_KEY, userId).catch(() => undefined);
    return changed;
}
