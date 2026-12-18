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

import { beginBatch, endBatch, internal, syncState } from '@legendapp/state';
import { setSyncEnabled } from './config';
import { notes$, noteListItems$, useNoteStore } from '../store/noteStore';
import { tasks$, subtasks$, useTaskStore } from '../store/taskStore';
import { projects$, projectShares$, useProjectStore } from '../store/projectStore';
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

/**
 * Empty every synced observable and the Zustand facades in memory.
 *
 * clearPersist only removes the stored copy; the in-memory values would still
 * render the previous user's data until the next server read. The observables
 * are emptied the way a server read applies changes (isLoadingRemote), so the
 * sync engine treats it as remote state and never uploads the emptying as a
 * delete of every row.
 */
export function resetInMemoryData(): void {
    const globalState = (internal as { globalState?: { isLoadingRemote?: boolean } }).globalState;
    try {
        endBatch(true);
        if (globalState) globalState.isLoadingRemote = true;
        beginBatch();
        try {
            for (const obs$ of allSynced) (obs$ as unknown as { set: (v: unknown) => void }).set({});
        } finally {
            if (globalState) globalState.isLoadingRemote = false;
            endBatch(true);
        }
    } catch {
        // Best effort: the Zustand reset below still hides the data.
    }
    useNoteStore.setState({ notes: [], archivedNotes: [], sharedNotes: [], listItems: {}, error: null });
    useTaskStore.setState({ tasks: [], subtasks: {}, error: null });
    useProjectStore.setState({ projects: [], sharedProjectIDs: new Set<string>(), error: null });
    useOfflineStore.getState().clearRejectedWrites();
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
    resetInMemoryData();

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
