import { describe, it, expect, vi, beforeEach } from 'vitest';

let currentUser = 'user-1';
let capturedOnError: ((error: unknown, params: any) => void) | undefined;

const upsert = vi.fn();
vi.mock('../../runtime', () => ({
    getSupabase: () => ({ from: () => ({ upsert }) }),
    getPersistPlugin: () => undefined,
    getCurrentUserId: () => currentUser,
}));

vi.mock('../config', () => ({ syncEnabled$: { get: () => true } }));

vi.mock('@legendapp/state/sync-plugins/supabase', () => ({
    syncedSupabase: (opts: any) => {
        capturedOnError = opts.onError;
        return {};
    },
}));

import { syncedTable } from '../syncedTable';
import { useOfflineStore } from '../../store/offlineStore';

function activate(onOrphaned?: (input: Record<string, any>) => boolean) {
    capturedOnError = undefined;
    const table$ = syncedTable<any>({ collection: 'tasks', persistName: 'st_test', onOrphaned });
    // Activation runs the lazy factory, which is what calls syncedSupabase.
    try {
        (table$ as any).peek();
    } catch {
        /* the stubbed synced config is not a real sync descriptor */
    }
    const onError = capturedOnError as ((error: unknown, params: any) => void) | undefined;
    if (!onError) throw new Error('onError not captured');
    return onError;
}

function makeParams(source = 'create') {
    return {
        type: 'set' as const,
        source,
        input: { recordID: 'task-1', title: 'Water plants' },
        retry: { retryNum: 0, cancelRetry: false },
        setParams: { update: vi.fn() },
        revert: vi.fn(),
    };
}

describe('syncedTable poison-write handling', () => {
    beforeEach(() => {
        currentUser = 'user-1';
        useOfflineStore.setState({ rejectedWrites: [], lastSyncError: null });
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('cancels, unwedges, reverts and records a constraint rejection', () => {
        const onError = activate();
        const params = makeParams();
        onError(new Error('violates foreign key constraint "fk"'), params);

        expect(params.retry.cancelRetry).toBe(true);
        expect(params.setParams.update).toHaveBeenCalledWith({ value: {}, mode: 'merge', changes: [] });
        expect(params.revert).toHaveBeenCalled();
        const rejected = useOfflineStore.getState().rejectedWrites;
        expect(rejected).toHaveLength(1);
        expect(rejected[0]).toMatchObject({ collection: 'tasks', recordID: 'task-1', action: 'create' });
        expect(rejected[0].message).toContain('"Water plants"');
    });

    it('keeps retrying a transient failure and leaves local work alone', () => {
        const onError = activate();
        const params = makeParams();
        onError(new Error('Failed to fetch'), params);

        expect(params.retry.cancelRetry).toBe(false);
        expect(params.setParams.update).not.toHaveBeenCalled();
        expect(params.revert).not.toHaveBeenCalled();
        expect(useOfflineStore.getState().rejectedWrites).toHaveLength(0);
    });

    it('keeps an RLS-denied write when the session has lapsed', () => {
        currentUser = '';
        const onError = activate();
        const params = makeParams();
        onError(new Error('new row violates row-level security policy for table "tasks"'), params);

        expect(params.retry.cancelRetry).toBe(false);
        expect(params.revert).not.toHaveBeenCalled();
    });

    it('records the same rejection only once across repeated callbacks', () => {
        const onError = activate();
        onError(new Error('new row violates check constraint "title_length"'), makeParams());
        onError(new Error('new row violates check constraint "title_length"'), makeParams());
        expect(useOfflineStore.getState().rejectedWrites).toHaveLength(1);
    });

    describe('recovering instead of discarding', () => {
        beforeEach(() => {
            upsert.mockReset();
        });

        it('saves the local row over an existing one when a create hits a duplicate key', async () => {
            upsert.mockResolvedValue({ error: null });
            const onError = activate();
            const params = makeParams('create');
            onError(new Error('duplicate key value violates unique constraint "tasks_pkey"'), params);

            expect(params.retry.cancelRetry).toBe(true);
            expect(params.setParams.update).toHaveBeenCalled();
            expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ recordID: 'task-1' }), { onConflict: 'recordID' });
            await Promise.resolve();
            await Promise.resolve();
            // Nothing is reverted or reported: the work is on the server.
            expect(params.revert).not.toHaveBeenCalled();
            expect(useOfflineStore.getState().rejectedWrites).toHaveLength(0);
        });

        it('falls back to rolling back when the server refuses the overwrite too', async () => {
            upsert.mockResolvedValue({ error: { message: 'new row violates row-level security policy' } });
            const onError = activate();
            const params = makeParams('create');
            onError(new Error('duplicate key value violates unique constraint "tasks_pkey"'), params);
            await new Promise((resolve) => setTimeout(resolve, 0));

            expect(params.revert).toHaveBeenCalled();
            expect(useOfflineStore.getState().rejectedWrites).toHaveLength(1);
        });

        it('does not treat a duplicate on an update as a lost reply', () => {
            const onError = activate();
            const params = makeParams('update');
            onError(new Error('duplicate key value violates unique constraint "x"'), params);
            expect(upsert).not.toHaveBeenCalled();
            expect(params.revert).toHaveBeenCalled();
        });

        it('keeps a row whose project was deleted by detaching it', () => {
            const onOrphaned = vi.fn().mockReturnValue(true);
            const onError = activate(onOrphaned);
            const params = makeParams('create');
            params.input = { recordID: 'task-1', title: 'Water plants', projectID: 'project-9' } as never;
            onError(new Error('insert or update on table "tasks" violates foreign key constraint "tasks_projectID_fkey"'), params);

            expect(onOrphaned).toHaveBeenCalledWith(expect.objectContaining({ projectID: 'project-9' }));
            expect(params.retry.cancelRetry).toBe(true);
            expect(params.revert).not.toHaveBeenCalled();
            expect(useOfflineStore.getState().rejectedWrites).toHaveLength(0);
        });

        it('rolls back and explains when the parent cannot be detached', () => {
            const onError = activate(() => false);
            const params = makeParams('create');
            params.input = { recordID: 'task-1', title: 'Water plants', projectID: 'project-9' } as never;
            onError(new Error('violates foreign key constraint "fk"'), params);

            expect(params.revert).toHaveBeenCalled();
            const [rejected] = useOfflineStore.getState().rejectedWrites;
            expect(rejected.message).toContain('deleted on another device');
        });

        it('rolls back a foreign key failure on a row with no project to detach from', () => {
            const onOrphaned = vi.fn();
            const onError = activate(onOrphaned);
            const params = makeParams('create');
            onError(new Error('violates foreign key constraint "fk"'), params);
            expect(onOrphaned).not.toHaveBeenCalled();
            expect(params.revert).toHaveBeenCalled();
        });
    });
});
