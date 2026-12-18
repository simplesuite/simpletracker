import { describe, expect, it, vi } from 'vitest';
import { adoptUser, LAST_USER_ID_KEY, wipeUserData, type WipeDeps } from './userDataWipe';

function makeDeps(initial: Record<string, string> = {}, cleared = true) {
    const data = { ...initial };
    const deps: WipeDeps = {
        clearLocalData: vi.fn().mockResolvedValue({ cleared }),
        cancelNotifications: vi.fn().mockResolvedValue(undefined),
        storage: {
            getItem: async (k) => data[k] ?? null,
            setItem: async (k, v) => { data[k] = v; },
            removeItem: async (k) => { delete data[k]; },
        },
    };
    return { deps, data };
}

describe('wipeUserData', () => {
    it('clears local data, cancels notifications and forgets the last user', async () => {
        const { deps, data } = makeDeps({ [LAST_USER_ID_KEY]: 'a' });
        expect(await wipeUserData(deps)).toEqual({ cleared: true });
        expect(deps.clearLocalData).toHaveBeenCalledTimes(1);
        expect(deps.cancelNotifications).toHaveBeenCalledTimes(1);
        expect(data[LAST_USER_ID_KEY]).toBeUndefined();
    });

    it('keeps the last user id when the wipe failed, and never throws', async () => {
        const { deps, data } = makeDeps({ [LAST_USER_ID_KEY]: 'a' }, false);
        (deps.cancelNotifications as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('x'));
        expect(await wipeUserData(deps)).toEqual({ cleared: false });
        expect(data[LAST_USER_ID_KEY]).toBe('a');
    });
});

describe('adoptUser', () => {
    it('wipes when a different user signs in, then records the new user', async () => {
        const { deps, data } = makeDeps({ [LAST_USER_ID_KEY]: 'a' });
        expect(await adoptUser('b', deps)).toBe(true);
        expect(deps.clearLocalData).toHaveBeenCalledTimes(1);
        expect(data[LAST_USER_ID_KEY]).toBe('b');
    });

    it('does not wipe for the same user or a first run', async () => {
        const same = makeDeps({ [LAST_USER_ID_KEY]: 'a' });
        expect(await adoptUser('a', same.deps)).toBe(false);
        const first = makeDeps();
        expect(await adoptUser('a', first.deps)).toBe(false);
        expect(same.deps.clearLocalData).not.toHaveBeenCalled();
        expect(first.deps.clearLocalData).not.toHaveBeenCalled();
        expect(first.data[LAST_USER_ID_KEY]).toBe('a');
    });
});
