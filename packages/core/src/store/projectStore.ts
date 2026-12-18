import { create } from 'zustand';
import { v4 as uuid } from 'uuid';
import { observe, syncState } from '@legendapp/state';
import { getSupabase, getCurrentUserId } from '../runtime';
import { syncedTable } from '../legend/syncedTable';
import {
    waitForPersistenceReady,
    waitForWritesToSettle,
    clearSyncError,
    writeErrorMessage,
    type WriteResult,
} from '../legend/syncWrites';
import { validateProjectName } from '../lib/validation';
import { lookupUserByID, isProjectSharedLocally } from '../lib/sharing';
import { useOfflineStore } from './offlineStore';
import { ensureSession } from '../lib/ensureSession';
import type { Project, ProjectShared } from '../types/index';

// ─── Synced observables (Legend-State) ──────────────────────────────────────
// projects$ = task_projects visible to the user (own + shared, per RLS).
// projectShares$ = task_projects_shared rows involving the user (as creator or
// recipient), used to derive the sharedProjectIDs set that note/task stores rely
// on for shared-item detection.

export const projects$ = syncedTable<Project>({
    collection: 'task_projects',
    persistName: 'st_projects',
});

export const projectShares$ = syncedTable<ProjectShared>({
    collection: 'task_projects_shared',
    persistName: 'st_project_shares',
});

interface ProjectStore {
    projects: Project[];
    /** Set of project IDs that are shared (shared by the user OR shared to the user) */
    sharedProjectIDs: Set<string>;
    loading: boolean;
    error: string | null;

    fetchProjects: () => Promise<void>;
    createProject: (name: string, description?: string) => Promise<Project | null>;
    createBlankProject: () => Promise<Project>;
    updateProject: (id: string, fields: Partial<Pick<Project, 'name' | 'description'>>) => Promise<boolean>;
    deleteProject: (id: string) => Promise<boolean>;
    shareProject: (projectID: string, userID: string) => Promise<boolean>;
    unshareProject: (projectID: string, sharedToID: string) => Promise<boolean>;
    getSharesForProject: (projectID: string) => Promise<ProjectShared[]>;
}

function currentUserID(): string {
    return getCurrentUserId();
}

function findProject(id: string): Project | undefined {
    // Read the live record first: the Zustand array is filled from it a frame
    // later, and a stale copy must never be the base for a write.
    const live = projects$[id]?.peek?.() as Project | undefined;
    if (live) return live;
    return useProjectStore.getState().projects.find((p) => p.recordID === id);
}

function projectIsShared(project: Project | undefined): boolean {
    if (!project) return false;
    const sharedProjectIDs = useProjectStore.getState().sharedProjectIDs;
    return isProjectSharedLocally(project.creatorID, project.recordID, currentUserID(), sharedProjectIDs);
}

// ─── Write-settlement helpers (see legend/syncWrites) ───────────────────────
const waitForProjectsPersistenceReady = () => waitForPersistenceReady(projects$);
const waitForProjectWritesToSettle = () => waitForWritesToSettle(projects$);

function setProjectWriteError(
    set: (state: { error: string }) => void,
    action: string,
    result: WriteResult
): void {
    set({ error: writeErrorMessage(action, result) });
}

export const useProjectStore = create<ProjectStore>((set, get) => ({
    projects: [],
    sharedProjectIDs: new Set<string>(),
    loading: false,
    error: null,

    fetchProjects: async () => {
        projects$.get();
        projectShares$.get();
    },

    createProject: async (name, description) => {
        const validation = validateProjectName(name);
        if (!validation.valid) {
            set({ error: validation.error || 'Invalid project name' });
            return null;
        }

        await waitForProjectsPersistenceReady();
        const now = Date.now();
        const project: Project = {
            recordID: uuid(),
            creatorID: currentUserID(),
            name: name.trim(),
            description: description?.trim() || '',
            createdAt: now,
            updatedAt: now,
        };

        clearSyncError(projects$);
        projects$[project.recordID].set(project as any);
        const saved = await waitForProjectWritesToSettle();
        if (!saved.saved) setProjectWriteError(set, 'create project', saved);
        else set({ error: null });
        return project;
    },

    createBlankProject: async () => {
        await waitForProjectsPersistenceReady();
        const now = Date.now();
        const project: Project = {
            recordID: uuid(),
            creatorID: currentUserID(),
            name: 'Untitled project',
            description: '',
            createdAt: now,
            updatedAt: now,
        };

        clearSyncError(projects$);
        projects$[project.recordID].set(project as any);
        const saved = await waitForProjectWritesToSettle();
        if (!saved.saved) setProjectWriteError(set, 'create project', saved);
        else set({ error: null });
        return project;
    },

    updateProject: async (id, fields) => {
        if (fields.name !== undefined) {
            const validation = validateProjectName(fields.name);
            if (!validation.valid) {
                set({ error: validation.error || 'Invalid project name' });
                return false;
            }
        }

        const project = findProject(id);
        if (!project) {
            set({ error: 'Project not found' });
            return false;
        }

        if (projectIsShared(project) && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return false;
        }

        const payload: Partial<Project> = { updatedAt: Date.now() };
        if (fields.name !== undefined) payload.name = fields.name.trim();
        if (fields.description !== undefined) payload.description = fields.description.trim();

        clearSyncError(projects$);
        projects$[id].assign(payload as any);
        const saved = await waitForProjectWritesToSettle();
        if (!saved.saved) {
            setProjectWriteError(set, 'save project', saved);
            return false;
        }
        set({ error: null });
        return true;
    },

    deleteProject: async (id) => {
        const project = findProject(id);

        if (projectIsShared(project) && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return false;
        }

        // Projects are OPTIONAL parents: deleting a project must NOT delete its
        // notes/tasks (no cascade on those FKs). We only delete the project row;
        // orphaned notes/tasks simply become project-less, which is valid.
        clearSyncError(projects$);
        projects$[id].delete();
        const deleted = await waitForProjectWritesToSettle();
        if (!deleted.saved) {
            setProjectWriteError(set, 'delete project', deleted);
            return false;
        }
        set({ error: null });
        return true;
    },

    // ─── Sharing (multi-user; requires connectivity — direct Supabase) ──────

    shareProject: async (projectID, userID) => {
        const uid = currentUserID();
        if (!useOfflineStore.getState().isOnline) {
            set({ error: 'You are offline. Sharing needs an internet connection.' });
            return false;
        }
        await ensureSession();

        const user = await lookupUserByID(userID);
        if (!user) {
            set({ error: 'User not found' });
            return false;
        }
        if (user.recordID === uid) {
            set({ error: 'Cannot share with yourself' });
            return false;
        }

        const { data: existing } = await getSupabase()
            .from('task_projects_shared')
            .select('recordID')
            .eq('projectID', projectID)
            .eq('sharedToID', user.recordID)
            .single();

        if (existing) {
            set({ error: 'Already shared with this user' });
            return false;
        }

        const shareRecord: ProjectShared = {
            recordID: uuid(),
            projectID,
            creatorID: uid,
            sharedToID: user.recordID,
            createdAt: Date.now(),
        };

        const { error } = await getSupabase().from('task_projects_shared').insert(shareRecord);
        if (error) {
            // A unique-violation (Postgres 23505) means a concurrent/duplicate
            // share beat us to it — the check-then-insert above is not atomic.
            // Treat it as the already-shared case rather than a hard failure, so
            // the (recommended) unique index on (projectID, sharedToID) closes
            // the race instead of surfacing a raw DB error.
            if ((error as { code?: string }).code === '23505') {
                set((state) => ({
                    sharedProjectIDs: new Set([...state.sharedProjectIDs, projectID]),
                    error: 'Already shared with this user',
                }));
                return false;
            }
            set({ error: error.message || 'Failed to share project' });
            return false;
        }

        // Reflect immediately in the shared set (the synced observable will also
        // pick it up, but this keeps shared-detection instant).
        set((state) => ({
            sharedProjectIDs: new Set([...state.sharedProjectIDs, projectID]),
            error: null,
        }));

        return true;
    },

    unshareProject: async (projectID, sharedToID) => {
        if (!useOfflineStore.getState().isOnline) {
            set({ error: 'You are offline. Removing a share needs an internet connection.' });
            return false;
        }
        await ensureSession();
        const { error } = await getSupabase()
            .from('task_projects_shared')
            .delete()
            .eq('projectID', projectID)
            .eq('sharedToID', sharedToID);

        if (error) {
            set({ error: error.message || 'Failed to unshare project' });
            return false;
        }

        // The share row is gone on the server; drop it from the local shared set
        // when it was the last one, then let the synced copy catch up. Without
        // this the project stays "shared" here and offline edits are refused.
        const remaining = Object.values((projectShares$.peek() as Record<string, ProjectShared> | undefined) ?? {}).some(
            (share) => share && share.projectID === projectID && share.sharedToID !== sharedToID
        );
        if (!remaining) {
            set((state) => {
                const next = new Set(state.sharedProjectIDs);
                next.delete(projectID);
                return { sharedProjectIDs: next };
            });
        }
        set({ error: null });
        try {
            await (syncState(projectShares$) as unknown as { sync: (o?: { resetLastSync?: boolean }) => Promise<void> | void }).sync({ resetLastSync: true });
        } catch {
            // The next refresh reconciles it.
        }
        return true;
    },

    getSharesForProject: async (projectID) => {
        if (!useOfflineStore.getState().isOnline) {
            set({ error: 'You are offline. Sharing details need an internet connection.' });
            return [];
        }
        await ensureSession();
        const { data, error } = await getSupabase()
            .from('task_projects_shared')
            .select('*')
            .eq('projectID', projectID);

        if (error) {
            set({ error: error.message || 'Failed to fetch shares' });
            return [];
        }

        return (data || []) as ProjectShared[];
    },
}));

// ─── Bridge: synced observables → Zustand state ─────────────────────────────

// Use rAF batching to prevent rapid re-execution during React render cycles
let projectsBatchPending = false;
let projectSharesBatchPending = false;

function processProjectsUpdate() {
    projectsBatchPending = false;
    const byId = projects$.get() || {};
    const projects = (Object.values(byId).filter(Boolean) as Project[]).sort(
        (a, b) => b.updatedAt - a.updatedAt
    );
    useProjectStore.setState({ projects });
}

function processProjectSharesUpdate() {
    projectSharesBatchPending = false;
    const byId = projectShares$.get() || {};
    const shares = Object.values(byId).filter(Boolean) as ProjectShared[];
    // Any project appearing in a share record (as creator or recipient) is shared.
    const sharedProjectIDs = new Set<string>();
    for (const s of shares) {
        sharedProjectIDs.add(s.projectID);
    }
    useProjectStore.setState({ sharedProjectIDs });
}

observe(() => {
    // Read the observable here so Legend-State tracks remote/local changes.
    void projects$.get();
    if (!projectsBatchPending) {
        projectsBatchPending = true;
        requestAnimationFrame(processProjectsUpdate);
    }
});

observe(() => {
    // Read the observable here so Legend-State tracks remote/local changes.
    void projectShares$.get();
    if (!projectSharesBatchPending) {
        projectSharesBatchPending = true;
        requestAnimationFrame(processProjectSharesUpdate);
    }
});
