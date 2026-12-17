import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '@simpletracker/core';

// react-native and AsyncStorage cannot be loaded in Node, so replace them with
// small fakes. The platform is mutable so tests can switch between Android and iOS.
const platform = vi.hoisted(() => ({ OS: 'android' }));
const storage = vi.hoisted(() => new Map<string, string>());

vi.mock('react-native', () => ({ Platform: platform }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: async (key: string) => storage.get(key) ?? null,
        setItem: async (key: string, value: string) => { storage.set(key, value); },
        removeItem: async (key: string) => { storage.delete(key); },
    },
}));

// The expo-notifications modules are loaded with dynamic imports. Fake each one.
const expo = vi.hoisted(() => ({
    scheduled: [] as Array<{ content: { title: string; data: Record<string, string> }; trigger: Record<string, unknown> }>,
    cancelAll: 0,
    granted: true,
}));

vi.mock('expo-notifications/build/NotificationsHandler', () => ({ setNotificationHandler: vi.fn() }));
vi.mock('expo-notifications/build/NotificationPermissions', () => ({
    getPermissionsAsync: async () => ({ granted: expo.granted }),
    requestPermissionsAsync: async () => ({ granted: expo.granted }),
}));
vi.mock('expo-notifications/build/setNotificationChannelAsync', () => ({ setNotificationChannelAsync: async () => undefined }));
vi.mock('expo-notifications/build/scheduleNotificationAsync', () => ({
    scheduleNotificationAsync: async (request: { content: { title: string; data: Record<string, string> }; trigger: Record<string, unknown> }) => {
        expo.scheduled.push(request);
        return `id-${expo.scheduled.length}`;
    },
}));
vi.mock('expo-notifications/build/cancelScheduledNotificationAsync', () => ({ cancelScheduledNotificationAsync: async () => undefined }));
vi.mock('expo-notifications/build/cancelAllScheduledNotificationsAsync', () => ({
    cancelAllScheduledNotificationsAsync: async () => {
        expo.cancelAll += 1;
        expo.scheduled.length = 0;
    },
}));
vi.mock('expo-notifications/build/getAllScheduledNotificationsAsync', () => ({ getAllScheduledNotificationsAsync: async () => [] }));
vi.mock('expo-notifications/build/NotificationsEmitter', () => ({
    addNotificationResponseReceivedListener: () => ({ remove: () => undefined }),
    getLastNotificationResponse: () => null,
    clearLastNotificationResponse: () => undefined,
}));
vi.mock('expo-notifications/build/NotificationChannelManager.types', () => ({ AndroidImportance: { DEFAULT: 3 } }));
vi.mock('expo-notifications/build/Notifications.types', () => ({
    SchedulableTriggerInputTypes: { DATE: 'date', DAILY: 'daily', CALENDAR: 'calendar' },
}));

const triggerTypes = { DATE: 'date', DAILY: 'daily', CALENDAR: 'calendar' } as never;
const ALL_ON = { day_of: true, before_due: true, overdue_daily: true };
const NINE_AM = { hour: 9, minute: 0 };

function task(dueDate: number | null, overrides: Partial<Task> = {}): Task {
    return { recordID: 't1', title: 'Pay rent', status: 'open', dueDate, ...overrides } as Task;
}

// Local-time helper: the tests run in America/New_York (see vitest.global-setup.ts).
const local = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();

let notifications: typeof import('./notifications');

beforeEach(async () => {
    storage.clear();
    expo.scheduled.length = 0;
    expo.cancelAll = 0;
    expo.granted = true;
    platform.OS = 'android';
    // The module keeps state (API promise, Android channel flag, sync queue), so load a fresh copy.
    vi.resetModules();
    notifications = await import('./notifications');
});

describe('reminderSpecs', () => {
    it('makes no reminders for a task without a due date', () => {
        expect(notifications.reminderSpecs(task(null), local(2026, 6, 1), triggerTypes, ALL_ON, NINE_AM)).toEqual([]);
    });

    it('ignores an invalid due date', () => {
        expect(notifications.reminderSpecs(task(Number.NaN), local(2026, 6, 1), triggerTypes, ALL_ON, NINE_AM)).toEqual([]);
    });

    it('schedules a day-of reminder and the first overdue reminder for a future date-only task', () => {
        const specs = notifications.reminderSpecs(task(local(2026, 6, 10)), local(2026, 6, 1, 12), triggerTypes, ALL_ON, NINE_AM);
        expect(specs.map((s) => s.kind)).toEqual(['day_of', 'overdue_daily']);
        expect(specs[0].trigger).toEqual({ type: 'date', date: new Date(local(2026, 6, 10, 9)) });
        // Overdue reminders start the morning after the due date.
        expect(specs[1].trigger).toEqual({ type: 'date', date: new Date(local(2026, 6, 11, 9)) });
    });

    it('adds a 15 minute warning for a task with a due time', () => {
        const due = local(2026, 6, 10, 14, 30);
        const specs = notifications.reminderSpecs(task(due), local(2026, 6, 1), triggerTypes, ALL_ON, NINE_AM);
        const before = specs.find((s) => s.kind === 'before_due');
        expect(before?.trigger).toEqual({ type: 'date', date: new Date(due - 15 * 60 * 1000) });
    });

    it('skips a day-of reminder whose time has already passed today', () => {
        const specs = notifications.reminderSpecs(task(local(2026, 6, 10)), local(2026, 6, 10, 10), triggerTypes, ALL_ON, NINE_AM);
        expect(specs.map((s) => s.kind)).toEqual(['overdue_daily']);
    });

    it('uses a repeating daily trigger once a task is overdue (Android)', () => {
        const specs = notifications.reminderSpecs(task(local(2026, 6, 1)), local(2026, 6, 10, 12), triggerTypes, ALL_ON, NINE_AM);
        expect(specs).toEqual([{ kind: 'overdue_daily', trigger: { type: 'daily', hour: 9, minute: 0 } }]);
    });

    it('uses a repeating calendar trigger once a task is overdue (iOS)', () => {
        platform.OS = 'ios';
        const specs = notifications.reminderSpecs(task(local(2026, 6, 1)), local(2026, 6, 10, 12), triggerTypes, ALL_ON, NINE_AM);
        expect(specs).toEqual([{ kind: 'overdue_daily', trigger: { type: 'calendar', hour: 9, minute: 0, repeats: true } }]);
    });

    it('makes nothing when every reminder kind is off', () => {
        const off = { day_of: false, before_due: false, overdue_daily: false };
        expect(notifications.reminderSpecs(task(local(2026, 6, 10, 14)), local(2026, 6, 1), triggerTypes, off, NINE_AM)).toEqual([]);
    });

    it('honours a custom reminder time', () => {
        const specs = notifications.reminderSpecs(task(local(2026, 6, 10)), local(2026, 6, 1), triggerTypes, ALL_ON, { hour: 18, minute: 30 });
        expect(specs[0].trigger).toEqual({ type: 'date', date: new Date(local(2026, 6, 10, 18, 30)) });
    });

    it('keeps the reminder at 9:00 local time on the spring-forward day', () => {
        // 2026-03-08 is the US daylight saving start: the local day is 23 hours long.
        const specs = notifications.reminderSpecs(task(local(2026, 3, 8)), local(2026, 3, 1), triggerTypes, ALL_ON, NINE_AM);
        const dayOf = (specs[0].trigger as { date: Date }).date;
        expect([dayOf.getFullYear(), dayOf.getMonth(), dayOf.getDate(), dayOf.getHours()]).toEqual([2026, 2, 8, 9]);
        const overdue = (specs[1].trigger as { date: Date }).date;
        expect([overdue.getMonth(), overdue.getDate(), overdue.getHours()]).toEqual([2, 9, 9]);
    });

    it('keeps the reminder at 9:00 local time on the fall-back day', () => {
        // 2026-11-01 is the US daylight saving end: the local day is 25 hours long.
        const specs = notifications.reminderSpecs(task(local(2026, 11, 1)), local(2026, 10, 25), triggerTypes, ALL_ON, NINE_AM);
        const dayOf = (specs[0].trigger as { date: Date }).date;
        expect([dayOf.getMonth(), dayOf.getDate(), dayOf.getHours()]).toEqual([10, 1, 9]);
    });
});

describe('reminder preferences', () => {
    it('defaults every kind to on', async () => {
        expect(await notifications.getReminderPreferences()).toEqual(ALL_ON);
    });

    it('only lets a stored false turn a kind off', async () => {
        storage.set('simpletracker.notifications.kinds', JSON.stringify({ day_of: false, before_due: 'no', overdue_daily: 0, unknown: false }));
        expect(await notifications.getReminderPreferences()).toEqual({ day_of: false, before_due: true, overdue_daily: true });
    });

    it('falls back to defaults for corrupt data', async () => {
        for (const raw of ['not json', 'null', '42', '[]']) {
            storage.set('simpletracker.notifications.kinds', raw);
            expect(await notifications.getReminderPreferences()).toEqual(ALL_ON);
        }
    });

    it('clamps an out-of-range reminder time to the defaults', async () => {
        storage.set('simpletracker.notifications.time', JSON.stringify({ hour: 27, minute: -3 }));
        expect(await notifications.getReminderTime()).toEqual({ hour: 9, minute: 0 });
        storage.set('simpletracker.notifications.time', 'garbage');
        expect(await notifications.getReminderTime()).toEqual({ hour: 9, minute: 0 });
    });

    it('saves a valid reminder time', async () => {
        expect(await notifications.setReminderTime({ hour: 7, minute: 45 })).toEqual({ hour: 7, minute: 45 });
        expect(await notifications.getReminderTime()).toEqual({ hour: 7, minute: 45 });
    });
});

describe('syncLocalTaskNotifications', () => {
    const futureDue = () => Date.now() + 5 * 24 * 60 * 60 * 1000;

    it('clears everything and schedules nothing when reminders are switched off', async () => {
        await notifications.syncLocalTaskNotifications([task(futureDue())]);
        expect(expo.scheduled).toHaveLength(0);
        expect(expo.cancelAll).toBe(1);
    });

    it('clears everything when the OS permission was revoked', async () => {
        storage.set('simpletracker.notifications.enabled', 'true');
        expo.granted = false;
        await notifications.syncLocalTaskNotifications([task(futureDue())]);
        expect(expo.scheduled).toHaveLength(0);
        expect(expo.cancelAll).toBe(1);
    });

    it('schedules reminders for open tasks only', async () => {
        storage.set('simpletracker.notifications.enabled', 'true');
        const open = task(futureDue(), { recordID: 'open' });
        const done = task(futureDue(), { recordID: 'done', status: 'completed' as Task['status'] });
        await notifications.syncLocalTaskNotifications([open, done]);
        const ids = new Set(expo.scheduled.map((s) => s.content.data.taskID));
        expect([...ids]).toEqual(['open']);
    });

    it('replaces earlier reminders instead of adding to them', async () => {
        storage.set('simpletracker.notifications.enabled', 'true');
        await notifications.syncLocalTaskNotifications([task(futureDue())]);
        const first = expo.scheduled.length;
        await notifications.syncLocalTaskNotifications([task(futureDue())]);
        expect(expo.scheduled).toHaveLength(first);
    });

    it('coalesces overlapping calls and ends with the newest task list', async () => {
        storage.set('simpletracker.notifications.enabled', 'true');
        const a = task(futureDue(), { recordID: 'a' });
        const b = task(futureDue(), { recordID: 'b' });
        const c = task(futureDue(), { recordID: 'c' });
        await Promise.all([
            notifications.syncLocalTaskNotifications([a]),
            notifications.syncLocalTaskNotifications([b]),
            notifications.syncLocalTaskNotifications([c]),
        ]);
        const ids = new Set(expo.scheduled.map((s) => s.content.data.taskID));
        expect([...ids]).toEqual(['c']);
        // First run plus one trailing run, not one run per call.
        expect(expo.cancelAll).toBe(2);
    });
});
