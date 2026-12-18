import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { syncState } from '@legendapp/state';
import * as fc from 'fast-check';

const TEST_USER_ID = 'test-user-id-12345';
const mockUserId = vi.hoisted(() => ({ value: 'test-user-id-12345' }));

// Mock the Legend-State synced-table factory with plain in-memory observables so
// store writes + the observe() bridge run without a real Supabase backend.
vi.mock('../../legend/syncedTable', async () => {
    const { observable } = await import('@legendapp/state');
    return {
        syncedTable: <T,>() => observable<Record<string, T>>({}),
    };
});

vi.mock('../../legend/config', () => ({
    setSyncEnabled: vi.fn(),
    syncEnabled$: { get: () => true },
}));

// Mock the core runtime seam (supabase/persistPlugin/getCurrentUserId).
vi.mock('../../runtime', () => ({
    getSupabase: () => ({ from: () => ({}) }),
    getPersistPlugin: () => undefined,
    getCurrentUserId: () => mockUserId.value,
}));

vi.mock('../../lib/sharing', () => ({
    isTaskSharedLocally: vi.fn().mockReturnValue(false),
}));

import { useTaskStore, tasks$, subtasks$ } from '../taskStore';
import { recurringChildRecordID } from '../../lib/recurrence';

const NUM_RUNS = 100;

/** Seed the source-of-truth observable; the bridge populates useTaskStore().tasks. */
function seedTasks(tasks: any[]): void {
    (tasks$ as any).set({});
    for (const t of tasks) {
        (tasks$ as any)[t.recordID].set(t);
    }
}

// Helper to reset store state.
function resetStoreState() {
    seedTasks([]);
    useTaskStore.setState({ tasks: [], subtasks: {}, statusFilter: 'open', loading: false, error: null });
}

/**
 * Feature: simpletracker-notes-tasks, Property 4: Task Creation Defaults
 *
 * For any valid title (1-255 characters) and authenticated user, creating a new task
 * SHALL produce a record with a non-empty recordID, creatorID equal to the user's ID,
 * the provided title, body="", status="open", dueDate=null, isRecurring=false,
 * completedAt=null, and createdAt equal to updatedAt.
 *
 * **Validates: Requirements 8.1**
 */
describe('Property 4: Task Creation Defaults', () => {
    beforeEach(() => {
        resetStoreState();
    });

    // Arbitrary for valid task titles: trimmed length between 1 and 255
    const validTitleArb = fc.string({ minLength: 1, maxLength: 255 })
        .filter((s) => s.trim().length >= 1 && s.trim().length <= 255);

    it('creates a task with non-empty recordID for any valid title', async () => {
        await fc.assert(
            fc.asyncProperty(validTitleArb, async (title) => {
                resetStoreState();
                const task = await useTaskStore.getState().createTask(title);
                expect(task).not.toBeNull();
                expect(task!.recordID).toBeDefined();
                expect(task!.recordID.length).toBeGreaterThan(0);
            }),
            { numRuns: NUM_RUNS }
        );
    });

    it('sets creatorID equal to the current user ID', async () => {
        await fc.assert(
            fc.asyncProperty(validTitleArb, async (title) => {
                resetStoreState();
                const task = await useTaskStore.getState().createTask(title);
                expect(task).not.toBeNull();
                expect(task!.creatorID).toBe(TEST_USER_ID);
            }),
            { numRuns: NUM_RUNS }
        );
    });

    it('stores the provided title (trimmed)', async () => {
        await fc.assert(
            fc.asyncProperty(validTitleArb, async (title) => {
                resetStoreState();
                const task = await useTaskStore.getState().createTask(title);
                expect(task).not.toBeNull();
                expect(task!.title).toBe(title.trim());
            }),
            { numRuns: NUM_RUNS }
        );
    });

    it('sets default fields: body="", status="open", dueDate=null, isRecurring=false, completedAt=null', async () => {
        await fc.assert(
            fc.asyncProperty(validTitleArb, async (title) => {
                resetStoreState();
                const task = await useTaskStore.getState().createTask(title);
                expect(task).not.toBeNull();
                expect(task!.body).toBe('');
                expect(task!.status).toBe('open');
                expect(task!.dueDate).toBeNull();
                expect(task!.isRecurring).toBe(false);
                expect(task!.completedAt).toBeNull();
            }),
            { numRuns: NUM_RUNS }
        );
    });

    it('sets createdAt equal to updatedAt', async () => {
        await fc.assert(
            fc.asyncProperty(validTitleArb, async (title) => {
                resetStoreState();
                const task = await useTaskStore.getState().createTask(title);
                expect(task).not.toBeNull();
                expect(task!.createdAt).toBe(task!.updatedAt);
            }),
            { numRuns: NUM_RUNS }
        );
    });
});

/**
 * Regression: getTaskById resolves a just-created task from the synced
 * observable even before the rAF bridge projects it into the `tasks` array.
 *
 * This guards the "Task not found" race: the detail page navigates to a new
 * task's id immediately after creation, so the lookup must not depend on the
 * (asynchronously-batched) Zustand array being up to date.
 */
describe('getTaskById resolves records before the bridge runs', () => {
    beforeEach(() => {
        resetStoreState();
    });

    it('returns a freshly createBlankTask-ed task while the tasks array is still empty', async () => {
        const task = await useTaskStore.getState().createBlankTask();

        // Simulate the pre-bridge state: the rAF-batched projection has not run,
        // so the Zustand array is empty even though the observable has the task.
        useTaskStore.setState({ tasks: [] });
        expect(useTaskStore.getState().tasks).toHaveLength(0);

        const found = useTaskStore.getState().getTaskById(task.recordID);
        expect(found).toBeDefined();
        expect(found!.recordID).toBe(task.recordID);
    });

    it('returns a freshly createTask-ed task while the tasks array is still empty', async () => {
        const task = await useTaskStore.getState().createTask('Buy milk');
        expect(task).not.toBeNull();

        useTaskStore.setState({ tasks: [] });
        const found = useTaskStore.getState().getTaskById(task!.recordID);
        expect(found).toBeDefined();
        expect(found!.title).toBe('Buy milk');
    });

    it('returns undefined for an unknown id', () => {
        expect(useTaskStore.getState().getTaskById('does-not-exist')).toBeUndefined();
    });
});

/**
 * Feature: simpletracker-notes-tasks, Property 8: Task Status Round-Trip
 *
 * For any open task, marking it complete SHALL set status="completed" and completedAt
 * to a non-null timestamp with updatedAt updated. Subsequently reopening it SHALL set
 * status="open", completedAt=null, and updatedAt updated. The task's title, body, and
 * projectID SHALL remain unchanged through both operations.
 *
 * **Validates: Requirements 9.1, 9.2**
 */
describe('Property 8: Task Status Round-Trip', () => {
    beforeEach(() => {
        resetStoreState();
    });

    // Arbitrary for valid task titles
    const validTitleArb = fc.string({ minLength: 1, maxLength: 100 })
        .filter((s) => s.trim().length >= 1 && s.trim().length <= 255);

    // Arbitrary for task body (any string)
    const bodyArb = fc.string({ maxLength: 200 });

    // Arbitrary for projectID (null or a uuid-like string)
    const projectIDArb = fc.option(fc.uuid(), { nil: null });

    it('completeTask sets status="completed" and completedAt to non-null, preserving title/body/projectID', async () => {
        await fc.assert(
            fc.asyncProperty(validTitleArb, bodyArb, projectIDArb, async (title, body, projectID) => {
                resetStoreState();

                // Create a task
                const task = await useTaskStore.getState().createTask(title);
                expect(task).not.toBeNull();

                // Update body and projectID
                await useTaskStore.getState().updateTask(task!.recordID, { body, projectID });

                // Complete the task
                const result = await useTaskStore.getState().completeTask(task!.recordID);
                expect(result.success).toBe(true);
                // Non-recurring task spawns nothing.
                expect(result.spawnedTask).toBeUndefined();

                // Verify status change
                const completedTask = useTaskStore.getState().tasks.find((t) => t.recordID === task!.recordID);
                expect(completedTask).toBeDefined();
                expect(completedTask!.status).toBe('completed');
                expect(completedTask!.completedAt).not.toBeNull();
                expect(completedTask!.completedAt).toBeGreaterThan(0);

                // Verify title/body/projectID preserved
                expect(completedTask!.title).toBe(title.trim());
                expect(completedTask!.body).toBe(body);
                expect(completedTask!.projectID).toBe(projectID);
            }),
            { numRuns: NUM_RUNS }
        );
    });

    it('reopenTask sets status="open" and completedAt=null, preserving title/body/projectID', async () => {
        await fc.assert(
            fc.asyncProperty(validTitleArb, bodyArb, projectIDArb, async (title, body, projectID) => {
                resetStoreState();

                // Create and complete a task
                const task = await useTaskStore.getState().createTask(title);
                expect(task).not.toBeNull();

                await useTaskStore.getState().updateTask(task!.recordID, { body, projectID });
                await useTaskStore.getState().completeTask(task!.recordID);

                // Reopen the task
                const result = await useTaskStore.getState().reopenTask(task!.recordID);
                expect(result).toBe(true);

                // Verify status restored
                const reopenedTask = useTaskStore.getState().tasks.find((t) => t.recordID === task!.recordID);
                expect(reopenedTask).toBeDefined();
                expect(reopenedTask!.status).toBe('open');
                expect(reopenedTask!.completedAt).toBeNull();

                // Verify title/body/projectID preserved
                expect(reopenedTask!.title).toBe(title.trim());
                expect(reopenedTask!.body).toBe(body);
                expect(reopenedTask!.projectID).toBe(projectID);
            }),
            { numRuns: NUM_RUNS }
        );
    });

    it('complete then reopen is a full round-trip preserving all data fields', async () => {
        await fc.assert(
            fc.asyncProperty(validTitleArb, bodyArb, projectIDArb, async (title, body, projectID) => {
                resetStoreState();

                // Create task with specific fields
                const task = await useTaskStore.getState().createTask(title);
                expect(task).not.toBeNull();

                await useTaskStore.getState().updateTask(task!.recordID, { body, projectID });

                // Complete then reopen
                await useTaskStore.getState().completeTask(task!.recordID);
                await useTaskStore.getState().reopenTask(task!.recordID);

                // Verify final state
                const finalTask = useTaskStore.getState().tasks.find((t) => t.recordID === task!.recordID);
                expect(finalTask).toBeDefined();
                expect(finalTask!.status).toBe('open');
                expect(finalTask!.completedAt).toBeNull();
                expect(finalTask!.title).toBe(title.trim());
                expect(finalTask!.body).toBe(body);
                expect(finalTask!.projectID).toBe(projectID);
            }),
            { numRuns: NUM_RUNS }
        );
    });
});

/**
 * Feature: simpletracker-notes-tasks, Property 11: Subtask Toggle Involution
 *
 * For any subtask, toggling its isCompleted state SHALL invert the boolean value
 * and update updatedAt. Toggling it twice SHALL restore the original isCompleted value.
 *
 * **Validates: Requirements 11.3**
 */
describe('Property 11: Subtask Toggle Involution', () => {
    beforeEach(() => {
        resetStoreState();
    });

    // Arbitrary for valid subtask titles (1-255 chars)
    const validSubtaskTitleArb = fc.string({ minLength: 1, maxLength: 100 })
        .filter((s) => s.trim().length >= 1 && s.trim().length <= 255);

    // Arbitrary for valid task titles
    const validTitleArb = fc.string({ minLength: 1, maxLength: 100 })
        .filter((s) => s.trim().length >= 1 && s.trim().length <= 255);

    it('single toggle inverts isCompleted from false to true', async () => {
        await fc.assert(
            fc.asyncProperty(validTitleArb, validSubtaskTitleArb, async (taskTitle, subtaskTitle) => {
                resetStoreState();

                // Create a task and add a subtask
                const task = await useTaskStore.getState().createTask(taskTitle);
                expect(task).not.toBeNull();

                const subtask = await useTaskStore.getState().addSubtask(task!.recordID, subtaskTitle);
                expect(subtask).not.toBeNull();
                expect(subtask!.isCompleted).toBe(false);

                // Toggle once
                const result = await useTaskStore.getState().toggleSubtask(subtask!.recordID);
                expect(result).toBe(true);

                // Verify inverted
                const subtasks = useTaskStore.getState().subtasks[task!.recordID];
                expect(subtasks).toBeDefined();
                const toggled = subtasks.find((s) => s.recordID === subtask!.recordID);
                expect(toggled).toBeDefined();
                expect(toggled!.isCompleted).toBe(true);
            }),
            { numRuns: NUM_RUNS }
        );
    });

    it('double toggle restores original isCompleted state (involution)', async () => {
        await fc.assert(
            fc.asyncProperty(validTitleArb, validSubtaskTitleArb, async (taskTitle, subtaskTitle) => {
                resetStoreState();

                // Create a task and add a subtask
                const task = await useTaskStore.getState().createTask(taskTitle);
                expect(task).not.toBeNull();

                const subtask = await useTaskStore.getState().addSubtask(task!.recordID, subtaskTitle);
                expect(subtask).not.toBeNull();
                const originalState = subtask!.isCompleted; // false

                // Toggle twice
                await useTaskStore.getState().toggleSubtask(subtask!.recordID);
                await useTaskStore.getState().toggleSubtask(subtask!.recordID);

                // Verify restored
                const subtasks = useTaskStore.getState().subtasks[task!.recordID];
                expect(subtasks).toBeDefined();
                const restored = subtasks.find((s) => s.recordID === subtask!.recordID);
                expect(restored).toBeDefined();
                expect(restored!.isCompleted).toBe(originalState);
            }),
            { numRuns: NUM_RUNS }
        );
    });

    it('toggle updates updatedAt timestamp', async () => {
        await fc.assert(
            fc.asyncProperty(validTitleArb, validSubtaskTitleArb, async (taskTitle, subtaskTitle) => {
                resetStoreState();

                // Create a task and add a subtask
                const task = await useTaskStore.getState().createTask(taskTitle);
                expect(task).not.toBeNull();

                const subtask = await useTaskStore.getState().addSubtask(task!.recordID, subtaskTitle);
                expect(subtask).not.toBeNull();
                const originalUpdatedAt = subtask!.updatedAt;

                // Small delay to ensure timestamp difference
                await new Promise((resolve) => setTimeout(resolve, 2));

                // Toggle
                await useTaskStore.getState().toggleSubtask(subtask!.recordID);

                // Verify updatedAt increased
                const subtasks = useTaskStore.getState().subtasks[task!.recordID];
                expect(subtasks).toBeDefined();
                const toggled = subtasks.find((s) => s.recordID === subtask!.recordID);
                expect(toggled).toBeDefined();
                expect(toggled!.updatedAt).toBeGreaterThanOrEqual(originalUpdatedAt);
            }),
            { numRuns: NUM_RUNS }
        );
    });
});

/**
 * Feature: simpletracker-notes-tasks, Property 12: Mutations Update Timestamp
 *
 * For any successful update operation on a task, the entity's updatedAt field
 * SHALL be set to a value greater than or equal to its previous updatedAt value.
 *
 * **Validates: Requirements 8.3**
 */
describe('Property 12: Mutations Update Timestamp', () => {
    beforeEach(() => {
        resetStoreState();
    });

    // Arbitrary for valid task titles
    const validTitleArb = fc.string({ minLength: 1, maxLength: 100 })
        .filter((s) => s.trim().length >= 1 && s.trim().length <= 255);

    // Arbitrary for new valid titles to update to
    const newTitleArb = fc.string({ minLength: 1, maxLength: 100 })
        .filter((s) => s.trim().length >= 1 && s.trim().length <= 255);

    // Arbitrary for body updates
    const bodyArb = fc.string({ maxLength: 200 });

    it('updateTask keeps every field when two edits start at the same moment', async () => {
        resetStoreState();
        const task = await useTaskStore.getState().createTask('Original');
        const id = task!.recordID;

        // Both calls read the task before either has written, which is what an
        // autosave of the body racing a title edit looks like.
        const [first, second] = await Promise.all([
            useTaskStore.getState().updateTask(id, { body: 'new body' }),
            useTaskStore.getState().updateTask(id, { title: 'New title' }),
        ]);
        expect(first && second).toBe(true);

        const saved = (tasks$ as any)[id].peek();
        expect(saved.body).toBe('new body');
        expect(saved.title).toBe('New title');
    });

    it('updateTask is not blocked by an old sync error', async () => {
        resetStoreState();
        const task = await useTaskStore.getState().createTask('Original');
        const id = task!.recordID;

        // A failed background read leaves an error behind on the collection.
        (syncState(tasks$ as any) as any).error.set(new Error('earlier read failed'));

        expect(await useTaskStore.getState().updateTask(id, { title: 'Renamed' })).toBe(true);
        expect((tasks$ as any)[id].peek().title).toBe('Renamed');
    });

    it('completeTask and reopenTask change only their own fields', async () => {
        resetStoreState();
        const task = await useTaskStore.getState().createTask('Original');
        const id = task!.recordID;
        await useTaskStore.getState().updateTask(id, { body: 'keep me' });

        await useTaskStore.getState().completeTask(id);
        expect((tasks$ as any)[id].peek()).toMatchObject({ status: 'completed', body: 'keep me' });
        await useTaskStore.getState().reopenTask(id);
        expect((tasks$ as any)[id].peek()).toMatchObject({ status: 'open', completedAt: null, body: 'keep me' });
    });

    it('updateTask rejects an invalid repeat setting and leaves the task unchanged', async () => {
        resetStoreState();
        const task = await useTaskStore.getState().createTask('Water plants');
        expect(task).not.toBeNull();
        const id = task!.recordID;

        for (const fields of [
            { isRecurring: true, recurrenceInterval: 0, recurrenceUnit: 'days' as const },
            { isRecurring: true, recurrenceInterval: -3, recurrenceUnit: 'days' as const },
            { isRecurring: true, recurrenceInterval: 1.5, recurrenceUnit: 'days' as const },
            { isRecurring: true, recurrenceInterval: 2, recurrenceUnit: 'fortnights' as never },
            { isRecurring: true, recurrenceInterval: null, recurrenceUnit: null },
        ]) {
            expect(await useTaskStore.getState().updateTask(id, { ...fields })).toBe(false);
            expect(useTaskStore.getState().error).toMatch(/Repeat/);
            expect(useTaskStore.getState().tasks.find((t) => t.recordID === id)!.isRecurring).toBe(false);
        }
    });

    it('updateTask accepts a valid repeat setting, and turning repeat off needs none', async () => {
        resetStoreState();
        const task = await useTaskStore.getState().createTask('Water plants');
        const id = task!.recordID;

        expect(await useTaskStore.getState().updateTask(id, { isRecurring: true, recurrenceInterval: 2, recurrenceUnit: 'weeks' })).toBe(true);
        expect(useTaskStore.getState().tasks.find((t) => t.recordID === id)!.recurrenceInterval).toBe(2);

        expect(await useTaskStore.getState().updateTask(id, { isRecurring: false, recurrenceInterval: null, recurrenceUnit: null })).toBe(true);
        // A title-only edit never re-checks the repeat setting.
        expect(await useTaskStore.getState().updateTask(id, { title: 'Water the plants' })).toBe(true);
    });

    it('updateTask increases updatedAt for title changes', async () => {
        await fc.assert(
            fc.asyncProperty(validTitleArb, newTitleArb, async (originalTitle, newTitle) => {
                resetStoreState();

                // Create a task
                const task = await useTaskStore.getState().createTask(originalTitle);
                expect(task).not.toBeNull();
                const originalUpdatedAt = task!.updatedAt;

                // Small delay to ensure timestamp difference
                await new Promise((resolve) => setTimeout(resolve, 2));

                // Update the title
                const result = await useTaskStore.getState().updateTask(task!.recordID, { title: newTitle });
                expect(result).toBe(true);

                // Verify updatedAt increased
                const updatedTask = useTaskStore.getState().tasks.find((t) => t.recordID === task!.recordID);
                expect(updatedTask).toBeDefined();
                expect(updatedTask!.updatedAt).toBeGreaterThanOrEqual(originalUpdatedAt);
            }),
            { numRuns: NUM_RUNS }
        );
    });

    it('updateTask increases updatedAt for body changes', async () => {
        await fc.assert(
            fc.asyncProperty(validTitleArb, bodyArb, async (title, newBody) => {
                resetStoreState();

                // Create a task
                const task = await useTaskStore.getState().createTask(title);
                expect(task).not.toBeNull();
                const originalUpdatedAt = task!.updatedAt;

                // Small delay to ensure timestamp difference
                await new Promise((resolve) => setTimeout(resolve, 2));

                // Update the body
                const result = await useTaskStore.getState().updateTask(task!.recordID, { body: newBody });
                expect(result).toBe(true);

                // Verify updatedAt increased
                const updatedTask = useTaskStore.getState().tasks.find((t) => t.recordID === task!.recordID);
                expect(updatedTask).toBeDefined();
                expect(updatedTask!.updatedAt).toBeGreaterThanOrEqual(originalUpdatedAt);
            }),
            { numRuns: NUM_RUNS }
        );
    });

    it('completeTask increases updatedAt', async () => {
        await fc.assert(
            fc.asyncProperty(validTitleArb, async (title) => {
                resetStoreState();

                // Create a task
                const task = await useTaskStore.getState().createTask(title);
                expect(task).not.toBeNull();
                const originalUpdatedAt = task!.updatedAt;

                // Small delay to ensure timestamp difference
                await new Promise((resolve) => setTimeout(resolve, 2));

                // Complete the task
                await useTaskStore.getState().completeTask(task!.recordID);

                // Verify updatedAt increased
                const completedTask = useTaskStore.getState().tasks.find((t) => t.recordID === task!.recordID);
                expect(completedTask).toBeDefined();
                expect(completedTask!.updatedAt).toBeGreaterThanOrEqual(originalUpdatedAt);
            }),
            { numRuns: NUM_RUNS }
        );
    });

    it('reopenTask increases updatedAt', async () => {
        await fc.assert(
            fc.asyncProperty(validTitleArb, async (title) => {
                resetStoreState();

                // Create and complete a task
                const task = await useTaskStore.getState().createTask(title);
                expect(task).not.toBeNull();

                await useTaskStore.getState().completeTask(task!.recordID);

                const completedTask = useTaskStore.getState().tasks.find((t) => t.recordID === task!.recordID);
                expect(completedTask).toBeDefined();
                const afterCompleteUpdatedAt = completedTask!.updatedAt;

                // Small delay to ensure timestamp difference
                await new Promise((resolve) => setTimeout(resolve, 2));

                // Reopen the task
                await useTaskStore.getState().reopenTask(task!.recordID);

                // Verify updatedAt increased
                const reopenedTask = useTaskStore.getState().tasks.find((t) => t.recordID === task!.recordID);
                expect(reopenedTask).toBeDefined();
                expect(reopenedTask!.updatedAt).toBeGreaterThanOrEqual(afterCompleteUpdatedAt);
            }),
            { numRuns: NUM_RUNS }
        );
    });
});

describe('completeTask recurring-occurrence spawning', () => {
    beforeEach(() => {
        resetStoreState();
    });

    // In the future so completing is on time and the next date is one interval later.
    const dueDate = new Date('2999-01-15T12:00:00Z').getTime();

    function seedRecurringTask(recordID = 'rec-1'): void {
        const now = Date.now();
        seedTasks([
            {
                recordID,
                creatorID: TEST_USER_ID,
                projectID: null,
                title: 'Water plants',
                body: '',
                status: 'open',
                dueDate,
                isRecurring: true,
                recurrenceInterval: 1,
                recurrenceUnit: 'weeks',
                recurrenceAnchor: 'due_date',
                completedAt: null,
                createdAt: now,
                updatedAt: now,
            },
        ]);
    }

    it('returns the spawned next occurrence for a recurring task', async () => {
        seedRecurringTask();
        const result = await useTaskStore.getState().completeTask('rec-1');

        expect(result.success).toBe(true);
        expect(result.spawnedTask).toBeDefined();
        expect(result.spawnedTask!.status).toBe('open');
        expect(result.spawnedTask!.completedAt).toBeNull();
        expect(result.spawnedTask!.recordID).not.toBe('rec-1');
        // due_date anchor: next due is one week after the original due date.
        expect(result.spawnedTask!.dueDate).toBe(
            new Date('2999-01-22T12:00:00Z').getTime()
        );

        // The spawned task actually landed in the store.
        const spawned = useTaskStore.getState().tasks.find(
            (t) => t.recordID === result.spawnedTask!.recordID
        );
        expect(spawned).toBeDefined();
    });

    it('spawns the SAME occurrence id when the same parent is completed again (no duplicate)', async () => {
        // First device completes.
        seedRecurringTask();
        const first = await useTaskStore.getState().completeTask('rec-1');
        expect(first.spawnedTask).toBeDefined();
        const childId = first.spawnedTask!.recordID;
        const spawnedCreatedAt = first.spawnedTask!.createdAt;

        // Simulate the parent coming back as OPEN (e.g. an unsynced second
        // device still sees it open) while the already-spawned child is present,
        // then complete again. The deterministic id means we recognize the
        // existing child and do NOT overwrite it.
        (tasks$ as any)['rec-1'].status.set('open');
        (tasks$ as any)['rec-1'].completedAt.set(null);

        const second = await useTaskStore.getState().completeTask('rec-1');
        expect(second.success).toBe(true);
        expect(second.spawnedTask!.recordID).toBe(childId);
        // Existing child preserved (same createdAt, not reset).
        expect(second.spawnedTask!.createdAt).toBe(spawnedCreatedAt);

        // Exactly one child exists in the store.
        const children = useTaskStore
            .getState()
            .tasks.filter((t) => t.recordID === childId);
        expect(children).toHaveLength(1);
    });

    it('does not spawn anything for a non-recurring task', async () => {
        const task = await useTaskStore.getState().createTask('one-off');
        const result = await useTaskStore.getState().completeTask(task!.recordID);
        expect(result.success).toBe(true);
        expect(result.spawnedTask).toBeUndefined();
    });
});

describe('completeTask failure handling and late completion', () => {
    beforeEach(() => {
        resetStoreState();
        (subtasks$ as any).set({});
        mockUserId.value = TEST_USER_ID;
    });

    function seedRecurring(recordID: string, dueDate: number | null): void {
        const now = Date.now();
        seedTasks([{
            recordID, creatorID: TEST_USER_ID, projectID: null, title: 'Water plants', body: '',
            status: 'open', dueDate, isRecurring: true, recurrenceInterval: 1, recurrenceUnit: 'weeks',
            recurrenceAnchor: 'due_date', completedAt: null, createdAt: now - 1000, updatedAt: now - 1000,
        }]);
    }

    it('skips ahead when a recurring task is completed late', async () => {
        const due = Date.now() - 20 * 24 * 60 * 60 * 1000;
        seedRecurring('late-1', due);
        const result = await useTaskStore.getState().completeTask('late-1');
        expect(result.spawnedTask!.dueDate).toBeGreaterThan(Date.now());
        expect(result.spawnedTask!.dueDate! - Date.now()).toBeLessThanOrEqual(7 * 24 * 60 * 60 * 1000 + 3600 * 1000);
    });

    it('reports spawnError and sets the store error when the next occurrence fails to save', async () => {
        seedRecurring('fail-1', Date.now() + 1000);
        const childID = recurringChildRecordID('fail-1');
        const off = (tasks$ as any).onChange(() => {
            if ((tasks$ as any)[childID].peek()) (syncState(tasks$ as any) as any).error.set(new Error('rejected'));
        });
        const result = await useTaskStore.getState().completeTask('fail-1');
        off();
        expect(result.success).toBe(true);
        expect(result.spawnedTask).toBeDefined();
        expect(result.spawnError).toContain('rejected');
        expect(useTaskStore.getState().error).toBe(result.spawnError);
        expect((tasks$ as any)['fail-1'].peek().status).toBe('completed');
    });

    it('reports failure when the parent write itself is rejected', async () => {
        seedRecurring('fail-2', Date.now() + 1000);
        const off = (tasks$ as any)['fail-2'].onChange(() => {
            (syncState(tasks$ as any) as any).error.set(new Error('denied'));
        });
        const result = await useTaskStore.getState().completeTask('fail-2');
        off();
        expect(result.success).toBe(false);
        expect(result.spawnedTask).toBeUndefined();
        expect(useTaskStore.getState().error).toContain('denied');
    });

    it('retrying Complete after a failed parent write still spawns exactly one occurrence', async () => {
        seedRecurring('retry-1', Date.now() + 1000);
        const off = (tasks$ as any)['retry-1'].onChange(() => {
            (syncState(tasks$ as any) as any).error.set(new Error('timeout'));
        });
        const first = await useTaskStore.getState().completeTask('retry-1');
        off();
        expect(first.success).toBe(false);
        const retry = await useTaskStore.getState().completeTask('retry-1');
        expect(retry.success).toBe(true);
        expect(retry.spawnedTask).toBeDefined();
        const children = Object.values((tasks$ as any).peek()).filter((t: any) => t.recordID === recurringChildRecordID('retry-1'));
        expect(children).toHaveLength(1);
    });

    it('keeps copied subtasks in their original order', async () => {
        seedRecurring('ord-1', Date.now() + 1000);
        for (const t of ['a', 'b', 'c']) await useTaskStore.getState().addSubtask('ord-1', t);
        const result = await useTaskStore.getState().completeTask('ord-1');
        const copies = Object.values((subtasks$ as any).peek()).filter((s: any) => s.taskID === result.spawnedTask!.recordID) as any[];
        expect(copies.sort((x, y) => x.createdAt - y.createdAt).map((s) => s.title)).toEqual(['a', 'b', 'c']);
    });

    it('reopening removes the next occurrence even if it was only opened (updatedAt bumped)', async () => {
        seedRecurring('reo-1', Date.now() + 1000);
        const result = await useTaskStore.getState().completeTask('reo-1');
        (tasks$ as any)[result.spawnedTask!.recordID].assign({ updatedAt: Date.now() + 5000 });
        await useTaskStore.getState().reopenTask('reo-1');
        expect((tasks$ as any)[result.spawnedTask!.recordID].peek()).toBeUndefined();
    });

    it('copies subtasks added in the same frame (not yet in the Zustand copy)', async () => {
        seedRecurring('sub-1', Date.now() + 1000);
        await useTaskStore.getState().addSubtask('sub-1', 'one');
        await useTaskStore.getState().addSubtask('sub-1', 'two');
        // The bridge runs on rAF, so the lagging copy has not caught up.
        useTaskStore.setState({ subtasks: {} });
        const result = await useTaskStore.getState().completeTask('sub-1');
        const copies = Object.values((subtasks$ as any).peek()).filter((s: any) => s.taskID === result.spawnedTask!.recordID);
        expect(copies.map((s: any) => s.title).sort()).toEqual(['one', 'two']);
    });
});

describe('subtask actions', () => {
    beforeEach(() => {
        resetStoreState();
        (subtasks$ as any).set({});
        mockUserId.value = TEST_USER_ID;
    });

    async function makeTask() {
        return (await useTaskStore.getState().createTask('Parent'))!.recordID;
    }

    it('enforces the 50-subtask limit from the live observable', async () => {
        const id = await makeTask();
        for (let i = 0; i < 50; i++) expect(await useTaskStore.getState().addSubtask(id, `s${i}`)).not.toBeNull();
        useTaskStore.setState({ subtasks: {} }); // stale copy
        expect(await useTaskStore.getState().addSubtask(id, 'extra')).toBeNull();
        expect(useTaskStore.getState().error).toContain('Maximum of 50');
    });

    it('updateSubtaskTitle trims the title', async () => {
        const id = await makeTask();
        const st = (await useTaskStore.getState().addSubtask(id, 'a'))!;
        expect(await useTaskStore.getState().updateSubtaskTitle(st.recordID, '  padded  ')).toBe(true);
        expect((subtasks$ as any)[st.recordID].peek().title).toBe('padded');
    });

    it('toggle, update, delete work on a subtask created this frame', async () => {
        const id = await makeTask();
        const st = (await useTaskStore.getState().addSubtask(id, 'a'))!;
        useTaskStore.setState({ subtasks: {} });
        expect(await useTaskStore.getState().toggleSubtask(st.recordID)).toBe(true);
        expect((subtasks$ as any)[st.recordID].peek().isCompleted).toBe(true);
        expect(await useTaskStore.getState().deleteSubtask(st.recordID)).toBe(true);
        expect((subtasks$ as any)[st.recordID].peek()).toBeUndefined();
    });

    it('create, toggle, update and delete report a failed save', async () => {
        const id = await makeTask();
        const fail = () => (syncState(subtasks$ as any) as any).error.set(new Error('rejected'));
        const state = () => useTaskStore.getState();

        let off = (subtasks$ as any).onChange(fail);
        expect(await state().addSubtask(id, 'x')).toBeNull();
        expect(state().error).toContain('rejected');
        off();

        const st = (await state().addSubtask(id, 'y'))!;
        expect(st).not.toBeNull();

        off = (subtasks$ as any).onChange(fail);
        expect(await state().toggleSubtask(st.recordID)).toBe(false);
        expect(state().error).toContain('rejected');
        set_null();
        expect(await state().updateSubtaskTitle(st.recordID, 'z')).toBe(false);
        expect(state().error).toContain('rejected');
        set_null();
        expect(await state().deleteSubtask(st.recordID)).toBe(false);
        expect(state().error).toContain('rejected');
        off();

        function set_null() { useTaskStore.setState({ error: null }); }
    });
});

describe('reopenTask with a recurring series', () => {
    beforeEach(() => {
        resetStoreState();
        (subtasks$ as any).set({});
        mockUserId.value = TEST_USER_ID;
    });

    async function seedAndComplete(withSubtask = false) {
        const now = Date.now();
        seedTasks([{
            recordID: 'ser-1', creatorID: TEST_USER_ID, projectID: null, title: 'Series', body: '',
            status: 'open', dueDate: now + 1000, isRecurring: true, recurrenceInterval: 1, recurrenceUnit: 'days',
            recurrenceAnchor: 'due_date', completedAt: null, createdAt: now - 1000, updatedAt: now - 1000,
        }]);
        if (withSubtask) await useTaskStore.getState().addSubtask('ser-1', 'step');
        const result = await useTaskStore.getState().completeTask('ser-1');
        return result.spawnedTask!.recordID;
    }

    const openCount = () =>
        Object.values((tasks$ as any).peek()).filter((t: any) => t.status === 'open').length;

    it('removes an untouched spawned child and its subtasks', async () => {
        const childID = await seedAndComplete(true);
        expect(openCount()).toBe(1);
        expect(Object.values((subtasks$ as any).peek()).some((s: any) => s.taskID === childID)).toBe(true);

        expect(await useTaskStore.getState().reopenTask('ser-1')).toBe(true);
        expect((tasks$ as any)[childID].peek()).toBeUndefined();
        expect(Object.values((subtasks$ as any).peek()).filter((s: any) => s.taskID === childID)).toHaveLength(0);
        expect((tasks$ as any)['ser-1'].peek().status).toBe('open');
        expect(openCount()).toBe(1);
        expect(useTaskStore.getState().error).toBeNull();
    });

    it('keeps an edited child and says so', async () => {
        const childID = await seedAndComplete();
        await new Promise((r) => setTimeout(r, 5));
        await useTaskStore.getState().updateTask(childID, { title: 'Edited' });

        expect(await useTaskStore.getState().reopenTask('ser-1')).toBe(true);
        expect((tasks$ as any)[childID].peek().title).toBe('Edited');
        expect(useTaskStore.getState().error).toContain('next occurrence was kept');
    });

    it('keeps a completed child', async () => {
        const childID = await seedAndComplete();
        await useTaskStore.getState().completeTask(childID);
        expect(await useTaskStore.getState().reopenTask('ser-1')).toBe(true);
        expect((tasks$ as any)[childID].peek().status).toBe('completed');
        expect(useTaskStore.getState().error).toContain('next occurrence was kept');
    });

    it('keeps a child whose subtask was checked off', async () => {
        const childID = await seedAndComplete(true);
        const sub = Object.values((subtasks$ as any).peek()).find((s: any) => s.taskID === childID) as any;
        await new Promise((r) => setTimeout(r, 5));
        await useTaskStore.getState().toggleSubtask(sub.recordID);
        await useTaskStore.getState().reopenTask('ser-1');
        expect((tasks$ as any)[childID].peek()).toBeDefined();
    });

    it('reopen then complete leaves exactly one open occurrence', async () => {
        await seedAndComplete();
        await useTaskStore.getState().reopenTask('ser-1');
        expect(openCount()).toBe(1); // only the parent
        await useTaskStore.getState().completeTask('ser-1');
        expect(openCount()).toBe(1); // only the child
        expect((tasks$ as any)['ser-1'].peek().status).toBe('completed');
    });

    it('does not touch other tasks when reopening a non-recurring task', async () => {
        const t = (await useTaskStore.getState().createTask('plain'))!;
        await useTaskStore.getState().completeTask(t.recordID);
        expect(await useTaskStore.getState().reopenTask(t.recordID)).toBe(true);
        expect(useTaskStore.getState().error).toBeNull();
    });
});

describe('creating tasks while signed out', () => {
    beforeEach(() => {
        resetStoreState();
        mockUserId.value = '';
    });
    afterEach(() => { mockUserId.value = TEST_USER_ID; });

    it('createTask refuses and writes nothing', async () => {
        expect(await useTaskStore.getState().createTask('Hello')).toBeNull();
        expect(useTaskStore.getState().error).toBe('You need to be signed in');
        expect(Object.keys((tasks$ as any).peek())).toHaveLength(0);
    });

    it('createBlankTask sets the error and writes nothing, still returning a task object', async () => {
        const task = await useTaskStore.getState().createBlankTask();
        expect(task.recordID).toBeTruthy();
        expect(useTaskStore.getState().error).toBe('You need to be signed in');
        expect(Object.keys((tasks$ as any).peek())).toHaveLength(0);
    });
});
