import { create } from 'zustand';
import { v4 as uuidv4 } from 'uuid';
import { observe, type Observable } from '@legendapp/state';
import { getCurrentUserId } from '../runtime';
import { syncedTable } from '../legend/syncedTable';
import {
    waitForPersistenceReady,
    waitForWritesToSettle,
    clearSyncError,
    writeErrorMessage,
    type WriteResult,
} from '../legend/syncWrites';
import { validateTaskTitle, validateSubtaskTitle, validateRecurrence } from '../lib/validation';
import { spawnRecurringTask, recurringChildRecordID, monthlyAnchorDay } from '../lib/recurrence';
import { isTaskSharedLocally } from '../lib/sharing';
import { useOfflineStore } from './offlineStore';
import { useProjectStore } from './projectStore';
import type { Task, Subtask } from '../types';

/**
 * Outcome of completeTask. `success` keeps the old boolean semantics callers
 * check; `spawnedTask` is the freshly created next occurrence when the completed
 * task was recurring, so the UI can confirm "next occurrence created for <date>".
 * It is undefined for a non-recurring task or a failed/no-op completion.
 */
export interface CompleteTaskResult {
    success: boolean;
    spawnedTask?: Task;
    /**
     * Set when the task itself was completed but saving the next occurrence
     * failed, so the series may have stopped. The same text is put in the store's
     * `error`. Callers that ignore it keep working.
     */
    spawnError?: string;
}

// ─── Synced observables (Legend-State) ──────────────────────────────────────
// RLS returns own tasks + shared-project tasks, synced into tasks$. Subtasks are
// their own collection. The bridge below projects these into Zustand state.

export const tasks$: Observable<Record<string, Task>> = syncedTable<Task>({
    collection: 'tasks',
    persistName: 'st_tasks',
    // A task saved into a project that another device has since deleted is kept:
    // it is detached from the project and saved again, instead of being discarded.
    onOrphaned: (input) => {
        const record = tasks$[input.recordID];
        if (!record?.peek?.()) return false;
        record.assign({ projectID: null, updatedAt: Date.now() } as any);
        return true;
    },
});

export const subtasks$ = syncedTable<Subtask>({
    collection: 'task_subtasks',
    persistName: 'st_subtasks',
});

interface TaskStore {
    tasks: Task[];
    subtasks: Record<string, Subtask[]>; // keyed by taskID
    statusFilter: 'open' | 'completed' | 'all';
    loading: boolean;
    error: string | null;

    setStatusFilter: (filter: 'open' | 'completed' | 'all') => void;
    fetchTasks: () => Promise<void>;
    /**
     * Read a single task straight from the synced observable (the source of
     * truth) rather than the rAF-batched `tasks` array. Returns a just-created
     * task immediately, before the bridge projects it into `tasks`, which
     * avoids the "Task not found" race when navigating to a new task's detail
     * page right after creating it.
     */
    getTaskById: (id: string) => Task | undefined;
    createTask: (title: string, projectID?: string | null) => Promise<Task | null>;
    createBlankTask: (projectID?: string | null) => Promise<Task>;
    updateTask: (id: string, fields: Partial<Pick<Task, 'title' | 'body' | 'dueDate' | 'projectID' | 'isRecurring' | 'recurrenceInterval' | 'recurrenceUnit' | 'recurrenceAnchor'>>) => Promise<boolean>;
    completeTask: (id: string) => Promise<CompleteTaskResult>;
    reopenTask: (id: string) => Promise<boolean>;
    deleteTask: (id: string) => Promise<boolean>;

    fetchSubtasks: (taskID: string) => Promise<void>;
    addSubtask: (taskID: string, title: string) => Promise<Subtask | null>;
    toggleSubtask: (subtaskID: string) => Promise<boolean>;
    updateSubtaskTitle: (subtaskID: string, title: string) => Promise<boolean>;
    deleteSubtask: (subtaskID: string) => Promise<boolean>;
}

/** Determine if a task is shared using LOCAL state only. */
function checkTaskIsShared(task: Task, uid: string): boolean {
    const sharedProjectIDs = useProjectStore.getState().sharedProjectIDs;
    return isTaskSharedLocally(task.creatorID, task.projectID, uid, sharedProjectIDs);
}

const SIGNED_OUT_ERROR = 'You need to be signed in';

function currentUserID(): string {
    return getCurrentUserId();
}

type TaskWriteResult = WriteResult;

const waitForTasksPersistenceReady = () => waitForPersistenceReady(tasks$);
const waitForTaskWritesToSettle = () => waitForWritesToSettle(tasks$);
const clearTaskSyncError = () => clearSyncError(tasks$);

const waitForSubtaskWritesToSettle = () => waitForWritesToSettle(subtasks$);
const clearSubtaskSyncError = () => clearSyncError(subtasks$);

function setSubtaskWriteError(set: (state: { error: string }) => void, action: string, result: TaskWriteResult): void {
    set({ error: writeErrorMessage(action, result) });
}

/** Subtasks of a task read from the live observable (the Zustand copy lags a frame). */
function liveSubtasksOf(taskID: string): Subtask[] {
    const all = (subtasks$.peek() || {}) as Record<string, Subtask | undefined>;
    return (Object.values(all).filter((st) => st && st.taskID === taskID) as Subtask[]).sort(
        (a, b) => a.createdAt - b.createdAt
    );
}

/** Original day-of-month of a monthly series, from the chain of earlier occurrences. */
function monthlyAnchorFor(task: Task): number | undefined {
    if (task.recurrenceUnit !== 'months') return undefined;
    const all = (tasks$.peek() || {}) as Record<string, Task | undefined>;
    const parentOf = new Map<string, Task>();
    for (const t of Object.values(all)) if (t?.isRecurring) parentOf.set(recurringChildRecordID(t.recordID), t);
    const ancestors: (number | null)[] = [];
    let cur: Task | undefined = parentOf.get(task.recordID);
    while (cur && ancestors.length < 36) {
        ancestors.push(cur.dueDate);
        cur = parentOf.get(cur.recordID);
    }
    return monthlyAnchorDay(task.dueDate, ancestors);
}

function setTaskWriteError(set: (state: { error: string }) => void, action: string, result: TaskWriteResult): void {
    set({ error: writeErrorMessage(action, result) });
}

function findTask(id: string): Task | undefined {
    // Read the live record first: the Zustand array is filled from it a frame
    // later, and a stale copy must never be the base for a write.
    const live = tasks$[id]?.peek?.() as Task | undefined;
    if (live) return live;
    return useTaskStore.getState().tasks.find((t) => t.recordID === id);
}

/** Find a subtask's parent taskID from the store. */
function findSubtaskParent(subtaskID: string): { taskID: string; subtask: Subtask } | null {
    const live = subtasks$[subtaskID]?.peek?.() as Subtask | undefined;
    if (live) return { taskID: live.taskID, subtask: live };
    const all = useTaskStore.getState().subtasks;
    for (const taskID of Object.keys(all)) {
        const st = all[taskID].find((s) => s.recordID === subtaskID);
        if (st) return { taskID, subtask: st };
    }
    return null;
}

export const useTaskStore = create<TaskStore>((set, get) => ({
    tasks: [],
    subtasks: {},
    statusFilter: 'open',
    loading: false,
    error: null,

    setStatusFilter: (filter) => {
        set({ statusFilter: filter });
    },

    fetchTasks: async () => {
        tasks$.get();
    },

    getTaskById: (id) => {
        // Prefer the already-projected Zustand array (keeps reference identity
        // for records the bridge has processed), then fall back to peeking the
        // observable for a record written this frame but not yet bridged.
        const fromState = get().tasks.find((t) => t.recordID === id);
        if (fromState) return fromState;
        const fromObservable = tasks$[id]?.peek?.();
        return (fromObservable as Task | undefined) || undefined;
    },

    createTask: async (title, projectID) => {
        const validation = validateTaskTitle(title);
        if (!validation.valid) {
            set({ error: validation.error || 'Invalid task title' });
            return null;
        }

        const uid = currentUserID();
        if (!uid) {
            set({ error: SIGNED_OUT_ERROR });
            return null;
        }
        await waitForTasksPersistenceReady();
        const now = Date.now();
        const newTask: Task = {
            recordID: uuidv4(),
            creatorID: uid,
            projectID: projectID || null,
            title: title.trim(),
            body: '',
            status: 'open',
            dueDate: null,
            isRecurring: false,
            recurrenceInterval: null,
            recurrenceUnit: null,
            recurrenceAnchor: 'due_date',
            completedAt: null,
            createdAt: now,
            updatedAt: now,
        };

        const sharedProjectIDs = useProjectStore.getState().sharedProjectIDs;
        const shared = isTaskSharedLocally(uid, newTask.projectID, uid, sharedProjectIDs);
        if (shared && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return null;
        }

        clearTaskSyncError();
        tasks$[newTask.recordID].set(newTask as any);
        const saved = await waitForTaskWritesToSettle();
        if (!saved.saved) setTaskWriteError(set, 'create task', saved);
        else set({ error: null });
        return newTask;
    },

    createBlankTask: async (projectID) => {
        const uid = currentUserID();
        await waitForTasksPersistenceReady();
        const now = Date.now();
        const newTask: Task = {
            recordID: uuidv4(),
            creatorID: uid,
            projectID: projectID || null,
            title: '',
            body: '',
            status: 'open',
            dueDate: null,
            isRecurring: false,
            recurrenceInterval: null,
            recurrenceUnit: null,
            recurrenceAnchor: 'due_date',
            completedAt: null,
            createdAt: now,
            updatedAt: now,
        };

        // createBlankTask always returns a task (matches previous contract), but it
        // is only written if allowed. Signed out: nothing is written, since a task
        // with an empty creator would be rejected by the server.
        if (!uid) {
            set({ error: SIGNED_OUT_ERROR });
            return newTask;
        }

        const sharedProjectIDs = useProjectStore.getState().sharedProjectIDs;
        const shared = isTaskSharedLocally(uid, newTask.projectID, uid, sharedProjectIDs);
        if (shared && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return newTask;
        }

        clearTaskSyncError();
        tasks$[newTask.recordID].set(newTask as any);
        const saved = await waitForTaskWritesToSettle();
        if (!saved.saved) setTaskWriteError(set, 'create task', saved);
        else set({ error: null });
        return newTask;
    },

    updateTask: async (id, fields) => {
        if (fields.title !== undefined) {
            const validation = validateTaskTitle(fields.title);
            if (!validation.valid) {
                set({ error: validation.error || 'Invalid task title' });
                return false;
            }
            fields.title = fields.title.trim();
        }

        const task = findTask(id);
        if (!task) {
            set({ error: 'Task not found' });
            return false;
        }

        // Check the recurrence the task will have after this update, so a bad
        // interval or unit can never be saved on a repeating task.
        const touchesRecurrence = 'isRecurring' in fields || 'recurrenceInterval' in fields || 'recurrenceUnit' in fields;
        const nextRecurring = fields.isRecurring ?? task.isRecurring;
        if (touchesRecurrence && nextRecurring) {
            const recurrence = validateRecurrence(
                'recurrenceInterval' in fields ? fields.recurrenceInterval : task.recurrenceInterval,
                'recurrenceUnit' in fields ? fields.recurrenceUnit : task.recurrenceUnit,
            );
            if (!recurrence.valid) {
                set({ error: recurrence.error || 'Invalid repeat setting' });
                return false;
            }
        }

        if (checkTaskIsShared(task, currentUserID()) && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return false;
        }

        // Clear a leftover error first. The wait below reports any sync error, so
        // an old failed read would otherwise make every later save look failed.
        clearTaskSyncError();
        // Apply first: the edit is stored locally even when the upload is slow.
        // (Waiting for earlier pending writes first could drop the edit entirely.)
        tasks$[id].assign({ ...fields, updatedAt: Date.now() } as any);
        const saved = await waitForTaskWritesToSettle();
        if (!saved.saved) {
            setTaskWriteError(set, 'save task', saved);
            return false;
        }
        set({ error: null });
        return true;
    },

    completeTask: async (id) => {
        const task = findTask(id);
        if (!task) {
            set({ error: 'Task not found' });
            return { success: false };
        }

        // Idempotency guard: only an OPEN task is completed. A recurring task
        // that is already completed falls through to the spawn step, so a retry
        // after a slow or failed write still creates the next occurrence. The
        // deterministic child id makes that safe: an existing child is reused.
        const retry = task.status === 'completed' && !!task.isRecurring;
        if (task.status !== 'open' && !retry) {
            return { success: true };
        }

        if (checkTaskIsShared(task, currentUserID()) && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return { success: false };
        }

        clearTaskSyncError();
        const now = retry ? (task.completedAt ?? Date.now()) : Date.now();
        const recurring = !!(task.isRecurring && task.recurrenceInterval && task.recurrenceUnit);
        const completedTask: Task = { ...task, status: 'completed', completedAt: now };

        // Writes the next occurrence locally (no waiting) under its deterministic
        // id, and returns it. An existing row (other device, earlier attempt) is
        // reused, never overwritten.
        const spawnNext = (): { task: Task; created: boolean } => {
            // Live observable, not get().subtasks: that copy lags a frame and would
            // drop subtasks added just before completing.
            const spawned = spawnRecurringTask(completedTask, liveSubtasksOf(id), monthlyAnchorFor(completedTask));
            const existing = tasks$[spawned.task.recordID]?.peek?.() as Task | undefined;
            if (existing) return { task: existing, created: false };
            const spawnedNow = Date.now();
            const newTask: Task = { ...spawned.task, createdAt: spawnedNow, updatedAt: spawnedNow };
            clearSubtaskSyncError();
            tasks$[newTask.recordID].set(newTask as any);
            spawned.subtasks.forEach((st, index) => {
                // + index keeps the copied checklist in order (sorted by createdAt).
                subtasks$[st.recordID].set({ ...st, createdAt: spawnedNow + index, updatedAt: spawnedNow + index } as any);
            });
            return { task: newTask, created: true };
        };

        if (!retry) tasks$[id].assign({ status: 'completed', completedAt: now, updatedAt: now } as any);
        const parentSaved = await waitForTaskWritesToSettle();
        if (!parentSaved.saved) {
            // The series must not end because this write was slow or failed: queue
            // the next occurrence anyway. Retrying Complete reuses it.
            if (recurring && !retry) spawnNext();
            setTaskWriteError(set, 'complete task', parentSaved);
            return { success: false };
        }
        set({ error: null });
        if (!recurring) return { success: true };

        clearTaskSyncError();
        const { task: child, created } = spawnNext();
        if (!created) return { success: true, spawnedTask: child };

        const childSaved = await waitForTaskWritesToSettle();
        const subSaved = liveSubtasksOf(child.recordID).length > 0 ? await waitForSubtaskWritesToSettle() : { saved: true, error: null };
        const failed = !childSaved.saved ? childSaved : !subSaved.saved ? subSaved : null;
        if (failed) {
            const spawnError = writeErrorMessage('save the next occurrence', failed);
            set({ error: spawnError });
            return { success: true, spawnedTask: child, spawnError };
        }
        return { success: true, spawnedTask: child };
    },

    reopenTask: async (id) => {
        const task = findTask(id);
        if (!task) {
            set({ error: 'Task not found' });
            return false;
        }

        if (checkTaskIsShared(task, currentUserID()) && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return false;
        }

        // Read before writing: `task` may be the live record, which the write changes.
        const wasCompleted = task.status === 'completed';
        const wasRecurring = task.isRecurring;
        const parentSnapshot: Task = { ...task };
        const parentSubtasks = liveSubtasksOf(id);
        clearTaskSyncError();
        clearSubtaskSyncError();
        tasks$[id].assign({ status: 'open', completedAt: null, updatedAt: Date.now() } as any);

        // Completing a recurring task spawned the next occurrence under a
        // deterministic id. Reopening the parent must not leave both open, so an
        // untouched child is removed; one the user has worked on is kept.
        let notice: string | null = null;
        let removedSubtasks = false;
        if (wasRecurring && wasCompleted) {
            const childID = recurringChildRecordID(id);
            const child = tasks$[childID]?.peek?.() as Task | undefined;
            if (child) {
                const childSubtasks = liveSubtasksOf(childID);
                // Compare only what the user can see, not updatedAt: opening the
                // occurrence rewrites its timestamp without changing anything.
                const expected = parentSnapshot.completedAt != null && parentSnapshot.recurrenceInterval && parentSnapshot.recurrenceUnit
                    ? spawnRecurringTask(parentSnapshot, parentSubtasks, monthlyAnchorFor(parentSnapshot)).task.dueDate
                    : undefined;
                const untouched =
                    child.status === 'open' &&
                    child.title === parentSnapshot.title &&
                    child.body === parentSnapshot.body &&
                    child.projectID === parentSnapshot.projectID &&
                    child.dueDate === expected &&
                    childSubtasks.length === parentSubtasks.length &&
                    childSubtasks.every((st, i) => !st.isCompleted && st.title === parentSubtasks[i].title);
                if (untouched) {
                    for (const st of childSubtasks) subtasks$[st.recordID].delete();
                    removedSubtasks = childSubtasks.length > 0;
                    tasks$[childID].delete();
                } else {
                    notice = 'Task reopened. The next occurrence was kept because it has already been changed.';
                }
            }
        }

        const saved = await waitForTaskWritesToSettle();
        if (!saved.saved) {
            setTaskWriteError(set, 'reopen task', saved);
            return false;
        }
        if (removedSubtasks) {
            const subSaved = await waitForSubtaskWritesToSettle();
            if (!subSaved.saved) {
                setSubtaskWriteError(set, 'reopen task', subSaved);
                return false;
            }
        }
        set({ error: notice });
        return true;
    },

    deleteTask: async (id) => {
        const task = findTask(id);

        if (task && checkTaskIsShared(task, currentUserID()) && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return false;
        }

        clearTaskSyncError();

        // Single delete. DB ON DELETE CASCADE removes task_subtasks rows.
        tasks$[id].delete();

        // Clear locally-synced subtasks for this task from their observable.
        const allSubs = subtasks$.get() || {};
        for (const subID of Object.keys(allSubs)) {
            if (allSubs[subID]?.taskID === id) {
                subtasks$[subID].delete();
            }
        }

        // The observable mutation is optimistic. Wait for the task DELETE to
        // settle so callers do not navigate away or report success while the
        // server row is still present (or the request has failed).
        const deleted = await waitForTaskWritesToSettle();
        if (!deleted.saved) {
            setTaskWriteError(set, 'delete task', deleted);
            return false;
        }

        set({ error: null });
        return true;
    },

    // ─── Subtasks ─────────────────────────────────────────────────────────

    fetchSubtasks: async (_taskID) => {
        subtasks$.get();
    },

    addSubtask: async (taskID, title) => {
        if (title.trim().length > 0) {
            const validation = validateSubtaskTitle(title);
            if (!validation.valid) {
                set({ error: validation.error || 'Invalid subtask title' });
                return null;
            }
        }

        const existing = liveSubtasksOf(taskID);
        if (existing.length >= 50) {
            set({ error: 'Maximum of 50 subtasks per task reached' });
            return null;
        }

        const task = findTask(taskID);
        if (task && checkTaskIsShared(task, currentUserID()) && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return null;
        }

        const now = Date.now();
        const newSubtask: Subtask = {
            recordID: uuidv4(),
            taskID,
            title: title.trim(),
            isCompleted: false,
            createdAt: now,
            updatedAt: now,
        };

        clearSubtaskSyncError();
        subtasks$[newSubtask.recordID].set(newSubtask as any);
        const saved = await waitForSubtaskWritesToSettle();
        if (!saved.saved) {
            setSubtaskWriteError(set, 'add subtask', saved);
            return null;
        }
        set({ error: null });
        return newSubtask;
    },

    toggleSubtask: async (subtaskID) => {
        const found = findSubtaskParent(subtaskID);
        if (!found) {
            set({ error: 'Subtask not found' });
            return false;
        }

        const task = findTask(found.taskID);
        if (task && checkTaskIsShared(task, currentUserID()) && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return false;
        }

        clearSubtaskSyncError();
        subtasks$[subtaskID].assign({
            isCompleted: !found.subtask.isCompleted,
            updatedAt: Date.now(),
        } as any);
        const saved = await waitForSubtaskWritesToSettle();
        if (!saved.saved) {
            setSubtaskWriteError(set, 'update subtask', saved);
            return false;
        }
        set({ error: null });
        return true;
    },

    updateSubtaskTitle: async (subtaskID, title) => {
        const validation = validateSubtaskTitle(title);
        if (!validation.valid) {
            set({ error: validation.error || 'Invalid subtask title' });
            return false;
        }

        const found = findSubtaskParent(subtaskID);
        if (!found) {
            set({ error: 'Subtask not found' });
            return false;
        }

        const task = findTask(found.taskID);
        if (task && checkTaskIsShared(task, currentUserID()) && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return false;
        }

        clearSubtaskSyncError();
        subtasks$[subtaskID].assign({ title: title.trim(), updatedAt: Date.now() } as any);
        const saved = await waitForSubtaskWritesToSettle();
        if (!saved.saved) {
            setSubtaskWriteError(set, 'update subtask', saved);
            return false;
        }
        set({ error: null });
        return true;
    },

    deleteSubtask: async (subtaskID) => {
        const found = findSubtaskParent(subtaskID);

        if (found) {
            const task = findTask(found.taskID);
            if (task && checkTaskIsShared(task, currentUserID()) && !useOfflineStore.getState().isOnline) {
                set({ error: 'Shared items require an internet connection' });
                return false;
            }
        }

        clearSubtaskSyncError();
        subtasks$[subtaskID].delete();
        const saved = await waitForSubtaskWritesToSettle();
        if (!saved.saved) {
            setSubtaskWriteError(set, 'delete subtask', saved);
            return false;
        }
        set({ error: null });
        return true;
    },
}));

// ─── Bridge: synced observables → Zustand state ─────────────────────────────
// Use rAF batching to prevent rapid re-execution during React render cycles
let tasksBatchPending = false;
let subtasksBatchPending = false;

function processTasksUpdate() {
    tasksBatchPending = false;
    const byId = tasks$.get() || {};
    const tasks = (Object.values(byId).filter(Boolean) as Task[]).sort(
        (a, b) => b.updatedAt - a.updatedAt
    );
    useTaskStore.setState({ tasks });
}

function processSubtasksUpdate() {
    subtasksBatchPending = false;
    const byId = subtasks$.get() || {};
    const items = Object.values(byId).filter(Boolean) as Subtask[];

    const grouped: Record<string, Subtask[]> = {};
    for (const st of items) {
        (grouped[st.taskID] ||= []).push(st);
    }
    for (const taskID of Object.keys(grouped)) {
        grouped[taskID].sort((a, b) => a.createdAt - b.createdAt);
    }

    useTaskStore.setState({ subtasks: grouped });
}

observe(() => {
    // Read the observable here so Legend-State tracks remote/local changes.
    void tasks$.get();
    if (!tasksBatchPending) {
        tasksBatchPending = true;
        requestAnimationFrame(processTasksUpdate);
    }
});

observe(() => {
    // Read the observable here so Legend-State tracks remote/local changes.
    void subtasks$.get();
    if (!subtasksBatchPending) {
        subtasksBatchPending = true;
        requestAnimationFrame(processSubtasksUpdate);
    }
});
