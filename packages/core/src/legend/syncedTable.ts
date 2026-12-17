/**
 * Factory for a synced Supabase-backed collection observable.
 *
 * Wraps `syncedSupabase` with simpleTracker's standard options so store code
 * only expresses what's specific to a collection: the table name, which rows to
 * pull (the `filter`), and which actions are allowed. Everything else — id
 * field mapping, local persistence, retry behavior, the auth gate — comes from
 * the shared config here and in ./config.
 *
 * The returned observable is in 'object' mode: keyed by recordID. So:
 *   - create: table$[recordID].set({ ...row })
 *   - update: table$[recordID].someField.set(value)   (or .set(partial))
 *   - delete: table$[recordID].delete()
 *   - read:   table$.get()  (activates syncing; returns Record<recordID, row>)
 */

import { observable, type Observable } from '@legendapp/state';
import { syncedSupabase } from '@legendapp/state/sync-plugins/supabase';
import { syncEnabled$ } from './config';
import { getSupabase, getPersistPlugin, getCurrentUserId } from '../runtime';
import { isDuplicateKeyViolation, isForeignKeyViolation, shouldAbandonWrite } from './syncErrors';
import { useOfflineStore } from '../store/offlineStore';

type PoisonHooks = {
    /** Latest local copy of a row, so recovery saves current edits rather than the original create. */
    getLatest?: (recordID: string) => Record<string, any> | undefined;
    /**
     * Called when a row was rejected because its project was deleted elsewhere.
     * Return true if the row was detached from the deleted parent and will be
     * saved again, so the user's work is kept.
     */
    onOrphaned?: (input: Record<string, any>) => boolean;
};

/** Stop the engine retrying a write and let it finish its bookkeeping. */
function stopRetrying(params: any): void {
    if (params.retry) params.retry.cancelRetry = true;
    try {
        params.setParams?.update?.({ value: {}, mode: 'merge', changes: [] });
    } catch {
        /* best-effort: worst case the pending counter stays up until reload */
    }
}

/** Roll the device back to the server's state and record what was not saved. */
function rollBackAndReport(collection: string, message: string, params: any, input: any): void {
    try {
        params.revert?.();
    } catch {
        /* best-effort */
    }

    const label = typeof input?.title === 'string' && input.title.trim()
        ? `"${input.title.trim()}"`
        : typeof input?.name === 'string' && input.name.trim()
            ? `"${input.name.trim()}"`
            : null;
    const reason = isForeignKeyViolation(message)
        ? `it belongs to something that was deleted on another device (${message})`
        : message;
    useOfflineStore.getState().addRejectedWrite({
        collection,
        recordID: input?.recordID ?? null,
        action: String(params.source ?? 'set'),
        message: label ? `${label}: ${reason}` : reason,
    });
}

/**
 * The server already has a row with this id, so a create can never succeed.
 * That is expected when an earlier attempt reached the server but its reply
 * was lost: the right move is to save the local copy over it, not to discard
 * the local copy. Returns false if the server refuses that too.
 */
async function saveOverExistingRow(collection: string, row: Record<string, any>): Promise<boolean> {
    try {
        const { error } = await getSupabase().from(collection).upsert(row, { onConflict: 'recordID' });
        return !error;
    } catch {
        return false;
    }
}

/**
 * Stop retrying a write the server will never accept, and keep the user's work
 * where it can be kept.
 *
 *  - Duplicate create: the row is already on the server (a lost reply), so save
 *    the current local copy over it.
 *  - Parent deleted elsewhere: when the row can live without the parent (a task
 *    or note in a deleted project), detach it and save it again.
 *  - Anything else the server will never accept: roll the device back to the
 *    server's state and record it so the UI can say what wasn't saved.
 *
 * Each step leans on Legend-State v3 internals (verified against
 * 3.0.0-beta.48):
 *  - `retry.cancelRetry` ends the CRUD plugin's per-item retry loop.
 *  - `setParams.update({ changes: [] })` makes the engine run its post-set
 *    bookkeeping. Without it, a batch whose only item failed never
 *    decrements `numPendingSets`, which leaves the collection "pending"
 *    for the whole session and blocks refresh from pulling it.
 *  - `revert()` restores the pre-write local value as a remote change, so
 *    it doesn't re-queue. The next full refresh then clears the leftover
 *    persisted pending entry, so the write doesn't replay on later launches.
 */
export function handlePoisonWrite(collection: string, message: string, params: any, input: any, hooks: PoisonHooks = {}): void {
    if (!params) return;
    let isAuthenticated = false;
    try {
        isAuthenticated = !!getCurrentUserId();
    } catch {
        isAuthenticated = false;
    }
    if (!shouldAbandonWrite({ message, type: params.type, isAuthenticated })) return;

    const recordID = input?.recordID;

    if (params.source === 'create' && recordID && isDuplicateKeyViolation(message)) {
        stopRetrying(params);
        const row = hooks.getLatest?.(recordID) ?? input;
        void saveOverExistingRow(collection, row).then((saved) => {
            if (!saved) rollBackAndReport(collection, message, params, input);
        });
        return;
    }

    if (recordID && input?.projectID && isForeignKeyViolation(message)) {
        let detached = false;
        try {
            detached = hooks.onOrphaned?.(input) === true;
        } catch {
            detached = false;
        }
        if (detached) {
            stopRetrying(params);
            return;
        }
    }

    stopRetrying(params);
    rollBackAndReport(collection, message, params, input);
}

export type SyncedActions = ('create' | 'read' | 'update' | 'delete')[];

export interface SyncedTableOptions {
    /** Supabase table name, e.g. 'notes', 'tasks', 'task_subtasks'. */
    collection: string;
    /**
     * Unique local persistence key for this collection. Must be stable and
     * distinct per table so IndexedDB/localStorage buckets don't collide.
     */
    persistName: string;
    /**
     * Restrict which server rows sync down to this client. Mirrors the RLS
     * SELECT policy but runs client-side to avoid pulling rows we don't want
     * cached locally. Receives the Supabase filter builder.
     */
    filter?: (select: any) => any;
    /**
     * For rows that can belong to a project: detach a row whose project was
     * deleted on another device, so it is kept instead of discarded. Return true
     * when the row was detached.
     */
    onOrphaned?: (input: Record<string, any>) => boolean;
    /**
     * Which CRUD actions this collection supports. Defaults to all four.
     * Shared/read-only collections can narrow this.
     */
    actions?: SyncedActions;
}

/**
 * Create a synced, persisted, auth-gated observable for a Supabase table.
 * Generic <TRow> is the row shape (e.g. Note, Task). The plugin's own types
 * assume an `id` PK; since ours is `recordID` we cast the props — the runtime
 * honors the globally-configured fieldId: 'recordID' (verified in the spike).
 */
export function syncedTable<TRow extends Record<string, any>>(
    options: SyncedTableOptions
): Observable<Record<string, TRow>> {
    const { collection, persistName, filter, actions, onOrphaned } = options;

    // Build the synced config lazily. Legend evaluates this function when the
    // observable is first activated (.get()), NOT at module load — so the
    // injected deps (getSupabase/getPersistPlugin) are read after configureCore,
    // regardless of import order.
    const makeSynced = () =>
        syncedSupabase({
            supabase: getSupabase(),
            collection,
            onError: (error: unknown, params: any) => {
                const message = error instanceof Error ? error.message : String(error);
                const input = params?.input ?? params?.setParams?.input;
                const recordID = input?.recordID;
                console.error(`[simpleTracker sync] ${collection} ${params?.source ?? 'unknown'} failed: ${message}`, {
                    recordID,
                    retryNum: params?.retry?.retryNum,
                });
                handlePoisonWrite(collection, message, params, input, {
                    getLatest: (id) => (table$ as any)[id]?.peek?.(),
                    onOrphaned,
                });
            },
            // Only sync while authenticated; flipped by the auth flow.
            enabled: syncEnabled$,
            actions: actions ?? ['read', 'create', 'update', 'delete'],
            ...(filter
                ? {
                    // `select` is a Supabase PostgrestFilterBuilder; typed
                    // loosely to avoid depending on @supabase/postgrest-js
                    // internals (keeps this portable for the shared core).
                    filter: (select: any) => filter(select),
                }
                : {}),
            persist: {
                name: persistName,
                plugin: getPersistPlugin() as any,
                // Persist pending changes and retry them on reconnect — the
                // setting that made the offline queue drain reliably in the spike.
                retrySync: true,
            },
            // Retry failed uploads indefinitely with backoff so a transient
            // failure never silently drops a mutation (the old engine's #1 bug).
            retry: {
                infinite: true,
                delay: 1000,
                backoff: 'exponential',
                maxDelay: 30000,
            },
        } as any);

    // observable(() => syncedFn) defers construction to first activation.
    const table$ = observable<Record<string, TRow>>(
        (() => makeSynced()) as any
    ) as Observable<Record<string, TRow>>;
    return table$;
}
