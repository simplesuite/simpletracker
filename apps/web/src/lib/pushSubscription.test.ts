import { describe, it, expect, vi, beforeEach } from 'vitest';

const { getUser, upsert, from } = vi.hoisted(() => {
    const upsert = vi.fn();
    const from = vi.fn(() => ({ upsert }));
    return { getUser: vi.fn(), upsert, from };
});

vi.mock('./supabase', () => ({
    supabase: { auth: { getUser }, from },
}));

import { saveSubscription } from './pushSubscription';

const sub = {
    endpoint: 'https://push.example/abc',
    toJSON: () => ({ keys: { p256dh: 'p', auth: 'a' } }),
} as unknown as PushSubscription;

describe('saveSubscription', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    it('returns false when there is no user', async () => {
        getUser.mockResolvedValue({ data: { user: null } });
        expect(await saveSubscription(sub)).toBe(false);
        expect(upsert).not.toHaveBeenCalled();
    });

    it('returns false when the database write fails', async () => {
        getUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
        upsert.mockResolvedValue({ error: { message: 'boom' } });
        expect(await saveSubscription(sub)).toBe(false);
    });

    it('upserts on (endpoint, app) with the current user id', async () => {
        getUser.mockResolvedValue({ data: { user: { id: 'u2' } } });
        upsert.mockResolvedValue({ error: null });
        expect(await saveSubscription(sub)).toBe(true);
        expect(from).toHaveBeenCalledWith('push_subscriptions');
        const [row, opts] = upsert.mock.calls[0];
        expect(opts).toEqual({ onConflict: 'endpoint,app' });
        expect(row).toMatchObject({ userID: 'u2', app: 'simpletracker', endpoint: sub.endpoint, keyP256dh: 'p', keyAuth: 'a' });
    });
});
