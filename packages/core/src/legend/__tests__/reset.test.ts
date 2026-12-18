import { beforeEach, describe, expect, it, vi } from 'vitest';

// Each fake collection carries its own pending count and clearPersist behaviour.
type FakeCollection = { name: string; pending: number; clearPersist: ReturnType<typeof vi.fn>; set: (v: unknown) => void };

const state = vi.hoisted(() => ({
    online: true,
    // reset.ts captures these objects once at import time, so they are created up
    // front and reset between tests rather than replaced.
    collections: Array.from({ length: 6 }, (_, index) => ({ name: `c${index}`, pending: 0, clearPersist: undefined as unknown, set: (v: unknown) => { state.sets.push([`c${index}`, v]); } })) as FakeCollection[],
    waited: [] as string[],
    drainTo: null as number | null,
    setSyncEnabled: vi.fn(),
    clearRejected: vi.fn(),
    setStates: [] as string[],
    sets: [] as Array<[string, unknown]>,
}));

vi.mock('@legendapp/state', () => ({
    syncState: (obs: FakeCollection) => obs,
    beginBatch: () => undefined,
    endBatch: () => undefined,
    internal: { globalState: { isLoadingRemote: false } },
}));
vi.mock('../config', () => ({ setSyncEnabled: state.setSyncEnabled }));
vi.mock('../../store/offlineStore', () => ({ useOfflineStore: { getState: () => ({ isOnline: state.online, clearRejectedWrites: state.clearRejected }) } }));
vi.mock('../refresh', () => ({
    pendingSetCount: (obs: FakeCollection) => obs.pending,
    waitForPendingSetsToDrain: async (obs: FakeCollection) => {
        state.waited.push(obs.name);
        if (state.drainTo !== null) obs.pending = state.drainTo;
    },
}));
vi.mock('../../store/noteStore', () => ({
    get notes$() { return state.collections[0]; },
    get noteListItems$() { return state.collections[1]; },
    useNoteStore: { setState: () => state.setStates.push('notes') },
}));
vi.mock('../../store/taskStore', () => ({
    get tasks$() { return state.collections[2]; },
    get subtasks$() { return state.collections[3]; },
    useTaskStore: { setState: () => state.setStates.push('tasks') },
}));
vi.mock('../../store/projectStore', () => ({
    get projects$() { return state.collections[4]; },
    get projectShares$() { return state.collections[5]; },
    useProjectStore: { setState: () => state.setStates.push('projects') },
}));

import { clearLocalData, countUnsyncedChanges, syncBeforeSignOut } from '../reset';

function setCollections(pending: number[] = [0, 0, 0, 0, 0, 0], failing: number[] = []) {
    state.collections.forEach((collection, index) => {
        collection.pending = pending[index] ?? 0;
        collection.clearPersist = failing.includes(index)
            ? vi.fn().mockRejectedValue(new Error('storage failed'))
            : vi.fn().mockResolvedValue(undefined);
    });
}

beforeEach(() => {
    state.online = true;
    state.waited = [];
    state.sets = [];
    state.setStates = [];
    state.clearRejected.mockClear();
    state.drainTo = null;
    state.setSyncEnabled.mockClear();
    setCollections();
});

describe('countUnsyncedChanges', () => {
    it('adds up the pending writes of every collection', () => {
        setCollections([1, 0, 2, 0, 0, 3]);
        expect(countUnsyncedChanges()).toBe(6);
    });
});

describe('syncBeforeSignOut', () => {
    it('returns 0 without waiting when nothing is pending', async () => {
        expect(await syncBeforeSignOut()).toBe(0);
        expect(state.waited).toEqual([]);
    });

    it('waits for uploads when online and reports what is left', async () => {
        setCollections([2, 0, 1, 0, 0, 0]);
        state.drainTo = 0;
        expect(await syncBeforeSignOut()).toBe(0);
        expect(state.waited.length).toBe(6);
    });

    it('reports changes that did not upload in time', async () => {
        setCollections([2, 0, 1, 0, 0, 0]);
        expect(await syncBeforeSignOut()).toBe(3);
    });

    it('does not wait while offline because nothing can upload', async () => {
        state.online = false;
        setCollections([0, 4, 0, 0, 0, 0]);
        expect(await syncBeforeSignOut()).toBe(4);
        expect(state.waited).toEqual([]);
    });
});

describe('clearLocalData', () => {
    it('stops syncing, clears every collection and reports success', async () => {
        const result = await clearLocalData();
        expect(state.setSyncEnabled).toHaveBeenCalledWith(false);
        state.collections.forEach((c) => expect(c.clearPersist).toHaveBeenCalledTimes(1));
        expect(result).toEqual({ cleared: true, discardedChanges: 0 });
    });

    it('empties the observables and Zustand stores and clears rejected writes', async () => {
        await clearLocalData();
        expect(state.sets).toHaveLength(6);
        expect(state.sets.every(([, v]) => JSON.stringify(v) === '{}')).toBe(true);
        expect(state.setStates).toEqual(['notes', 'tasks', 'projects']);
        expect(state.clearRejected).toHaveBeenCalledTimes(1);
    });

    it('reports how many unsynced changes it discarded', async () => {
        setCollections([0, 0, 2, 1, 0, 0]);
        expect((await clearLocalData()).discardedChanges).toBe(3);
    });

    it('does not throw when a collection cannot be cleared, and says so', async () => {
        setCollections([0, 0, 0, 0, 0, 0], [2]);
        const result = await clearLocalData();
        expect(result.cleared).toBe(false);
        // The other collections are still cleared.
        expect(state.collections[0].clearPersist).toHaveBeenCalled();
        expect(state.collections[5].clearPersist).toHaveBeenCalled();
    });
});
