import { describe, it, expect } from 'vitest';
import dayjs from 'dayjs';
import {
    calculateNextDueDate,
    monthlyAnchorDay,
    spawnRecurringTask,
    recurringChildRecordID,
    recurringChildSubtaskRecordID,
    MAX_SKIP_ITERATIONS,
} from '../recurrence';
import type { Task, Subtask } from '../../types';

describe('calculateNextDueDate', () => {
    const baseTimestamp = dayjs('2024-01-15T12:00:00.000Z').valueOf();
    const completedTimestamp = dayjs('2024-01-20T10:00:00.000Z').valueOf();

    it('adds interval to originalDueDate when anchor is "due_date" and dueDate is set', () => {
        const result = calculateNextDueDate('due_date', baseTimestamp, completedTimestamp, 7, 'days');
        const expected = dayjs(baseTimestamp).add(7, 'days').valueOf();
        expect(result).toBe(expected);
    });

    it('falls back to completedAt when anchor is "due_date" but dueDate is null', () => {
        const result = calculateNextDueDate('due_date', null, completedTimestamp, 7, 'days');
        const expected = dayjs(completedTimestamp).add(7, 'days').valueOf();
        expect(result).toBe(expected);
    });

    it('uses completedAt when anchor is "completed_date"', () => {
        const result = calculateNextDueDate('completed_date', baseTimestamp, completedTimestamp, 7, 'days');
        const expected = dayjs(completedTimestamp).add(7, 'days').valueOf();
        expect(result).toBe(expected);
    });

    it('handles weeks unit correctly', () => {
        const result = calculateNextDueDate('due_date', baseTimestamp, completedTimestamp, 2, 'weeks');
        const expected = dayjs(baseTimestamp).add(2, 'weeks').valueOf();
        expect(result).toBe(expected);
    });

    it('handles months unit correctly', () => {
        const result = calculateNextDueDate('due_date', baseTimestamp, completedTimestamp, 1, 'months');
        const expected = dayjs(baseTimestamp).add(1, 'months').valueOf();
        expect(result).toBe(expected);
    });

    it('handles large intervals', () => {
        const result = calculateNextDueDate('completed_date', null, completedTimestamp, 365, 'days');
        const expected = dayjs(completedTimestamp).add(365, 'days').valueOf();
        expect(result).toBe(expected);
    });
});

describe('spawnRecurringTask', () => {
    const now = Date.now();

    const completedTask: Task = {
        recordID: 'task-123',
        creatorID: 'user-456',
        projectID: 'project-789',
        title: 'Weekly Review',
        body: 'Review all open items',
        status: 'completed',
        dueDate: dayjs('2024-01-15').valueOf(),
        isRecurring: true,
        recurrenceInterval: 1,
        recurrenceUnit: 'weeks',
        recurrenceAnchor: 'due_date',
        completedAt: dayjs('2024-01-16').valueOf(),
        createdAt: now - 100000,
        updatedAt: now,
    };

    const subtasks: Subtask[] = [
        {
            recordID: 'sub-1',
            taskID: 'task-123',
            title: 'Check emails',
            isCompleted: true,
            createdAt: now - 50000,
            updatedAt: now - 10000,
        },
        {
            recordID: 'sub-2',
            taskID: 'task-123',
            title: 'Update tracker',
            isCompleted: false,
            createdAt: now - 40000,
            updatedAt: now - 40000,
        },
    ];

    it('creates a new task with status "open" and completedAt null', () => {
        const result = spawnRecurringTask(completedTask, subtasks);
        expect(result.task.status).toBe('open');
        expect(result.task.completedAt).toBeNull();
    });

    it('copies title, body, and projectID from the completed task', () => {
        const result = spawnRecurringTask(completedTask, subtasks);
        expect(result.task.title).toBe(completedTask.title);
        expect(result.task.body).toBe(completedTask.body);
        expect(result.task.projectID).toBe(completedTask.projectID);
    });

    it('copies recurrence settings from the completed task', () => {
        const result = spawnRecurringTask(completedTask, subtasks);
        expect(result.task.isRecurring).toBe(completedTask.isRecurring);
        expect(result.task.recurrenceInterval).toBe(completedTask.recurrenceInterval);
        expect(result.task.recurrenceUnit).toBe(completedTask.recurrenceUnit);
        expect(result.task.recurrenceAnchor).toBe(completedTask.recurrenceAnchor);
    });

    it('calculates the correct next due date based on anchor', () => {
        const result = spawnRecurringTask(completedTask, subtasks);
        const expectedDueDate = dayjs(completedTask.dueDate!).add(1, 'weeks').valueOf();
        expect(result.task.dueDate).toBe(expectedDueDate);
    });

    it('copies subtask titles with isCompleted set to false', () => {
        const result = spawnRecurringTask(completedTask, subtasks);
        expect(result.subtasks).toHaveLength(2);
        expect(result.subtasks[0].title).toBe('Check emails');
        expect(result.subtasks[0].isCompleted).toBe(false);
        expect(result.subtasks[1].title).toBe('Update tracker');
        expect(result.subtasks[1].isCompleted).toBe(false);
    });

    it('handles empty subtasks array', () => {
        const result = spawnRecurringTask(completedTask, []);
        expect(result.subtasks).toHaveLength(0);
    });

    it('uses completedAt as fallback when anchor is "due_date" but dueDate is null', () => {
        const taskNoDueDate: Task = {
            ...completedTask,
            dueDate: null,
        };
        const result = spawnRecurringTask(taskNoDueDate, subtasks);
        const expectedDueDate = dayjs(taskNoDueDate.completedAt!).add(1, 'weeks').valueOf();
        expect(result.task.dueDate).toBe(expectedDueDate);
    });

    it('copies creatorID from the completed task', () => {
        const result = spawnRecurringTask(completedTask, subtasks);
        expect(result.task.creatorID).toBe(completedTask.creatorID);
    });

    it('derives a DETERMINISTIC child recordID from the parent (cross-device dedup)', () => {
        // Two independent clients completing the same parent must agree on the
        // child id so the server collapses them into one occurrence.
        const a = spawnRecurringTask(completedTask, subtasks);
        const b = spawnRecurringTask(completedTask, subtasks);
        expect(a.task.recordID).toBe(b.task.recordID);
        expect(a.task.recordID).toBe(recurringChildRecordID(completedTask.recordID));
        // Different parents must yield different child ids.
        const other = spawnRecurringTask({ ...completedTask, recordID: 'task-999' }, subtasks);
        expect(other.task.recordID).not.toBe(a.task.recordID);
    });

    it('derives deterministic, parent-scoped subtask recordIDs', () => {
        const a = spawnRecurringTask(completedTask, subtasks);
        const b = spawnRecurringTask(completedTask, subtasks);
        expect(a.subtasks.map((s) => s.recordID)).toEqual(b.subtasks.map((s) => s.recordID));
        expect(a.subtasks[0].recordID).toBe(recurringChildSubtaskRecordID(a.task.recordID, 0));
        expect(a.subtasks[1].recordID).toBe(recurringChildSubtaskRecordID(a.task.recordID, 1));
        // Every copied subtask belongs to the spawned child.
        for (const st of a.subtasks) expect(st.taskID).toBe(a.task.recordID);
        // Positional ids are distinct.
        expect(a.subtasks[0].recordID).not.toBe(a.subtasks[1].recordID);
    });
});

// Expected dates below are written out by hand rather than recomputed with dayjs,
// so these tests can fail if the maths is wrong. The suite runs in
// America/New_York (see test/global-setup.ts).
describe('calculateNextDueDate with fixed dates', () => {
    const local = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();
    const parts = (ms: number) => { const d = new Date(ms); return [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()]; };

    it('clamps a month-end due date to the end of a shorter month', () => {
        expect(parts(calculateNextDueDate('due_date', local(2026, 1, 31, 9), 0, 1, 'months'))).toEqual([2026, 2, 28, 9, 0]);
        // 2028 is a leap year.
        expect(parts(calculateNextDueDate('due_date', local(2028, 1, 31, 9), 0, 1, 'months'))).toEqual([2028, 2, 29, 9, 0]);
    });

    it('rolls over the year boundary', () => {
        expect(parts(calculateNextDueDate('due_date', local(2026, 12, 15, 9), 0, 2, 'months'))).toEqual([2027, 2, 15, 9, 0]);
    });

    it('keeps the wall-clock time across the spring-forward day (days and weeks)', () => {
        // 2026-03-08 has only 23 hours, but "1 day later" is still 09:00 local time.
        expect(parts(calculateNextDueDate('due_date', local(2026, 3, 7, 9), 0, 1, 'days'))).toEqual([2026, 3, 8, 9, 0]);
        expect(parts(calculateNextDueDate('due_date', local(2026, 3, 4, 9), 0, 1, 'weeks'))).toEqual([2026, 3, 11, 9, 0]);
    });

    it('keeps the wall-clock time across the fall-back day', () => {
        // 2026-11-01 has 25 hours.
        expect(parts(calculateNextDueDate('due_date', local(2026, 10, 31, 9), 0, 1, 'days'))).toEqual([2026, 11, 1, 9, 0]);
    });

    it('adds exact elapsed time for hours and minutes', () => {
        const before = local(2026, 3, 7, 9);
        expect(calculateNextDueDate('due_date', before, 0, 24, 'hours') - before).toBe(24 * 60 * 60 * 1000);
        expect(calculateNextDueDate('due_date', before, 0, 90, 'minutes') - before).toBe(90 * 60 * 1000);
    });

    it('anchors to the completion time for "completed_date"', () => {
        expect(parts(calculateNextDueDate('completed_date', local(2026, 1, 1, 9), local(2026, 2, 10, 15, 30), 1, 'weeks'))).toEqual([2026, 2, 17, 15, 30]);
    });

    it('falls back to the completion time when there is no due date', () => {
        expect(parts(calculateNextDueDate('due_date', null, local(2026, 2, 10, 15, 30), 3, 'days'))).toEqual([2026, 2, 13, 15, 30]);
    });

    // Known limitations, recorded so a change in behaviour is a deliberate decision.
    it('drifts off the 31st after a short month because only the previous due date is known', () => {
        const feb = calculateNextDueDate('due_date', local(2026, 1, 31, 9), 0, 1, 'months');
        const mar = calculateNextDueDate('due_date', feb, 0, 1, 'months');
        expect(parts(mar)).toEqual([2026, 3, 28, 9, 0]);
    });

    it('skips ahead to a future date when a weekly task is completed 3 weeks late', () => {
        const due = local(2026, 3, 1, 9);
        const completed = local(2026, 3, 22, 9, 30);
        const next = calculateNextDueDate('due_date', due, completed, 1, 'weeks');
        // Mar 1 + 4 weeks = Mar 29, same weekday (Sunday) and 09:00.
        expect(parts(next)).toEqual([2026, 3, 29, 9, 0]);
        expect(new Date(next).getDay()).toBe(new Date(due).getDay());
        expect(next).toBeGreaterThan(completed);
    });

    it('is strictly after completedAt when completed exactly on a due boundary', () => {
        const due = local(2026, 3, 1, 9);
        const completed = local(2026, 3, 8, 9);
        expect(parts(calculateNextDueDate('due_date', due, completed, 1, 'weeks'))).toEqual([2026, 3, 15, 9, 0]);
    });

    it('leaves a task completed on time unchanged', () => {
        const due = local(2026, 3, 1, 9);
        expect(parts(calculateNextDueDate('due_date', due, local(2026, 3, 1, 8), 1, 'weeks'))).toEqual([2026, 3, 8, 9, 0]);
        expect(parts(calculateNextDueDate('due_date', due, local(2026, 2, 20, 8), 1, 'weeks'))).toEqual([2026, 3, 8, 9, 0]);
    });

    it('skips ahead for days and months keeping the wall-clock time across DST', () => {
        expect(parts(calculateNextDueDate('due_date', local(2026, 3, 1, 9), local(2026, 3, 10, 12), 2, 'days'))).toEqual([2026, 3, 11, 9, 0]);
        expect(parts(calculateNextDueDate('due_date', local(2026, 1, 15, 9), local(2026, 4, 20, 9), 1, 'months'))).toEqual([2026, 5, 15, 9, 0]);
    });

    it('skips ahead arithmetically for hours and minutes', () => {
        const due = local(2026, 3, 1, 9);
        const hour = 60 * 60 * 1000;
        const completed = due + 10 * hour + 5;
        expect(calculateNextDueDate('due_date', due, completed, 4, 'hours')).toBe(due + 12 * hour);
        const min = 60 * 1000;
        expect(calculateNextDueDate('due_date', due, due + 100 * min, 30, 'minutes')).toBe(due + 120 * min);
        // exact boundary moves to the following slot
        expect(calculateNextDueDate('due_date', due, due + 60 * min, 30, 'minutes')).toBe(due + 90 * min);
    });

    it('computes hour skips in constant time for a very old due date', () => {
        const due = local(2000, 1, 1, 0);
        const completed = local(2026, 3, 1, 0);
        const next = calculateNextDueDate('due_date', due, completed, 1, 'minutes');
        expect(next).toBeGreaterThan(completed);
        expect(next - completed).toBeLessThanOrEqual(60 * 1000);
    });

    it('stops after MAX_SKIP_ITERATIONS and restarts from the completion time', () => {
        const due = local(2000, 1, 1, 9);
        const completed = local(2026, 3, 1, 9);
        // Daily task ~9,500 days late: beyond the cap.
        const next = calculateNextDueDate('due_date', due, completed, 1, 'days');
        expect(MAX_SKIP_ITERATIONS).toBe(1000);
        expect(next).toBeGreaterThan(completed);
        expect(parts(next)).toEqual([2026, 3, 2, 9, 0]);
    });
});

describe('month-end recurrence', () => {
    const d = (iso: string) => dayjs(iso).valueOf();
    it('returns to the 31st after a clamped month', () => {
        const feb = calculateNextDueDate('due_date', d('2025-01-31T09:00:00'), d('2025-01-31T10:00:00'), 1, 'months', 31);
        expect(dayjs(feb).format('YYYY-MM-DD')).toBe('2025-02-28');
        const mar = calculateNextDueDate('due_date', feb, feb, 1, 'months', 31);
        expect(dayjs(mar).format('YYYY-MM-DD')).toBe('2025-03-31');
    });
    it('recovers the anchor day from earlier occurrences', () => {
        expect(monthlyAnchorDay(d('2025-02-28T09:00:00'), [d('2025-01-31T09:00:00')])).toBe(31);
        expect(monthlyAnchorDay(d('2025-03-31T09:00:00'), [d('2025-02-28T09:00:00'), d('2025-01-31T09:00:00')])).toBe(31);
    });
    it('ignores ancestors after the user moved the date', () => {
        expect(monthlyAnchorDay(d('2025-02-15T09:00:00'), [d('2025-01-31T09:00:00')])).toBe(15);
    });
});
