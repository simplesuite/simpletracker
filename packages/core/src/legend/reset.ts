/**
 * Clears all locally-persisted synced data.
 *
 * Called on logout so a subsequent user on the same browser/device does not see
 * the previous user's notes/tasks/projects rendered from local persistence
 * before server reconciliation. Server data is already RLS-scoped per user; this
 * clears the LOCAL copy.
 *
 * Kept separate from config.ts to avoid a circular import (the stores import
 * from config/syncedTable; this module imports the stores' observables).
 */

import { syncState } from '@legendapp/state';
import { setSyncEnabled } from './config';
import { notes$, noteListItems$ } from '../store/noteStore';
import { tasks$, subtasks$ } from '../store/taskStore';
import { projects$, projectShares$ } from '../store/projectStore';
import { useOfflineStore } from '../store/offlineStore';
import { pendingSetCount, waitForPendingSetsToDrain } from './refresh';

const allSynced = [
    notes$,
    noteListItems$,
    tasks$,
    subtasks$,
    projects$,
    projectShares$,
];

/** Number of local writes (creates, edits, deletes) the server has not confirmed yet. */
export function countUnsyncedChanges(): number {
    return allSynced.reduce((total, obs$) => total + pendingSetCount(obs$), 0);
}

/**
 * Give unsynced local changes a chance to reach the server before the local
 * copy is wiped on sign-out. Waits up to `timeoutMs` per collection when the
 * device is online. Returns how many changes are STILL unsynced, so the caller
 * can warn the user before discarding them.
 */
export async function syncBeforeSignOut(timeoutMs = 10000): Promise<number> {
    if (countUnsyncedChanges() === 0) return 0;
    if (useOfflineStore.getState().isOnline) {
        await Promise.all(allSynced.map((obs$) => waitForPendingSetsToDrain(obs$, timeoutMs)));
    }
    return countUnsyncedChanges();
}

export type ClearLocalDataResult = {
    /** False when at least one collection's local copy could not be cleared. */
    cleared: boolean;
    /** Unsynced changes that were discarded by the wipe. */
    discardedChanges: number;
};

/**
 * Stop syncing and wipe local persistence for every synced collection.
 * Never throws, so logout can always proceed, but reports what happened so the
 * caller can tell the user when data was discarded or could not be removed.
 */
export async function clearLocalData(): Promise<ClearLocalDataResult> {
    const discardedChanges = countUnsyncedChanges();

    // Stop syncing first so nothing re-populates while we clear.
    setSyncEnabled(false);

    const results = await Promise.all(
        allSynced.map(async (obs$) => {
            try {
                await syncState(obs$).clearPersist();
                return true;
            } catch {
                return false;
            }
        })
    );

    return { cleared: results.every(Boolean), discardedChanges };
}
