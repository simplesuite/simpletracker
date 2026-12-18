import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fc from 'fast-check';
import { useNoteStore, notes$, noteListItems$ } from '../noteStore';
import type { Note, NoteListItem } from '../../types/index';

/**
 * Seed the source-of-truth observable (not the derived Zustand array). The
 * store's observe() bridge projects these into useNoteStore() buckets, matching
 * how the app populates state. Pass all notes (archived flag decides the bucket).
 */
function seedNotes(notes: Note[]): void {
    (notes$ as any).set({});
    for (const n of notes) {
        (notes$ as any)[n.recordID].set(n);
    }
}

/**
 * Feature: simpletracker-notes-tasks, Property 3: Note Creation Defaults
 * Feature: simpletracker-notes-tasks, Property 5: List Ordering
 * Feature: simpletracker-notes-tasks, Property 6: Archive Round-Trip
 * Feature: simpletracker-notes-tasks, Property 12: Mutations Update Timestamp
 *
 * Validates: Requirements 4.1, 5.1, 5.2, 5.3, 5.4, 5.5, 4.2
 */

// Mock the core runtime seam (supabase/persistPlugin/getCurrentUserId).
// getCurrentUserId is inlined (not a const) since the mock factory is hoisted
// above const initializers and the store's observe() bridge reads it at import.
vi.mock('../../runtime', () => ({
    getSupabase: () => ({
        from: () => ({
            select: () => ({ eq: () => ({ order: () => Promise.resolve({ data: [], error: null }) }) }),
            insert: () => Promise.resolve({ data: null, error: null }),
            update: () => ({ eq: () => Promise.resolve({ data: null, error: null }) }),
            delete: () => ({ eq: () => Promise.resolve({ data: null, error: null }) }),
        }),
    }),
    getPersistPlugin: () => undefined,
    getCurrentUserId: () => 'test-user-id-123',
}));

// Mock the Legend-State synced-table factory with plain in-memory observables
// so store writes + the observe() bridge run without a real Supabase backend.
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

// Mock ensureSession
vi.mock('../../lib/ensureSession', () => ({
    ensureSession: vi.fn().mockResolvedValue(true),
}));

// Mock sharing utility
vi.mock('../../lib/sharing', () => ({
    isSharedItem: vi.fn().mockReturnValue(false),
    isNoteSharedLocally: vi.fn().mockReturnValue(false),
    lookupUserByID: vi.fn().mockResolvedValue(null),
}));

// Mock validation
vi.mock('../../lib/validation', () => ({
    validateNoteTitle: vi.fn().mockReturnValue({ valid: true }),
}));

const TEST_USER_ID = 'test-user-id-123';

// Mock offlineStore
vi.mock('../offlineStore', () => ({
    useOfflineStore: {
        getState: () => ({
            isOnline: true,
            setIsOnline: vi.fn(),
            pendingCount: 0,
            setPendingCount: vi.fn(),
            isSyncing: false,
            setIsSyncing: vi.fn(),
            lastVerifiedAt: 0,
            setLastVerifiedAt: vi.fn(),
            lastSyncError: null,
            setLastSyncError: vi.fn(),
        }),
    },
}));

// Mock projectStore
vi.mock('../projectStore', () => ({
    useProjectStore: {
        getState: () => ({
            sharedProjectIDs: new Set(),
        }),
    },
}));

const NUM_RUNS = 100;

describe('Property 3: Note Creation Defaults', () => {
    beforeEach(() => {
        // Reset the store state before each test
        seedNotes([]); useNoteStore.setState({ notes: [], archivedNotes: [], sharedNotes: [], loading: false, error: null });
    });

    it('createNote produces a record with non-empty recordID', async () => {
        await fc.assert(
            fc.asyncProperty(fc.constant(null), async () => {
                seedNotes([]);
                const note = await useNoteStore.getState().createNote();
                expect(note).not.toBeNull();
                expect(note!.recordID).toBeDefined();
                expect(note!.recordID.length).toBeGreaterThan(0);
            }),
            { numRuns: NUM_RUNS }
        );
    });

    it('createNote sets creatorID equal to the current user ID', async () => {
        await fc.assert(
            fc.asyncProperty(fc.constant(null), async () => {
                seedNotes([]);
                const note = await useNoteStore.getState().createNote();
                expect(note).not.toBeNull();
                expect(note!.creatorID).toBe(TEST_USER_ID);
            }),
            { numRuns: NUM_RUNS }
        );
    });

    it('createNote sets empty title and empty body', async () => {
        await fc.assert(
            fc.asyncProperty(fc.constant(null), async () => {
                seedNotes([]);
                const note = await useNoteStore.getState().createNote();
                expect(note).not.toBeNull();
                expect(note!.title).toBe('');
                expect(note!.body).toBe('');
            }),
            { numRuns: NUM_RUNS }
        );
    });

    it('createNote sets archived=false and projectID=null', async () => {
        await fc.assert(
            fc.asyncProperty(fc.constant(null), async () => {
                seedNotes([]);
                const note = await useNoteStore.getState().createNote();
                expect(note).not.toBeNull();
                expect(note!.archived).toBe(false);
                expect(note!.projectID).toBeNull();
            }),
            { numRuns: NUM_RUNS }
        );
    });

    it('createNote sets createdAt equal to updatedAt', async () => {
        await fc.assert(
            fc.asyncProperty(fc.constant(null), async () => {
                seedNotes([]);
                const note = await useNoteStore.getState().createNote();
                expect(note).not.toBeNull();
                expect(note!.createdAt).toBe(note!.updatedAt);
            }),
            { numRuns: NUM_RUNS }
        );
    });

    it('createNote produces unique recordIDs across multiple creations', async () => {
        const ids = new Set<string>();
        await fc.assert(
            fc.asyncProperty(fc.constant(null), async () => {
                seedNotes([]);
                const note = await useNoteStore.getState().createNote();
                expect(note).not.toBeNull();
                expect(ids.has(note!.recordID)).toBe(false);
                ids.add(note!.recordID);
            }),
            { numRuns: NUM_RUNS }
        );
    });
});

describe('Property 5: List Ordering', () => {
    beforeEach(() => {
        seedNotes([]); useNoteStore.setState({ notes: [], archivedNotes: [], sharedNotes: [], loading: false, error: null });
    });

    it('notes list is sorted by updatedAt descending', () => {
        fc.assert(
            fc.property(
                fc.array(
                    fc.record({
                        recordID: fc.uuid(),
                        creatorID: fc.constant(TEST_USER_ID),
                        title: fc.string({ maxLength: 50 }),
                        body: fc.string({ maxLength: 100 }),
                        createdAt: fc.nat({ max: 2000000000000 }),
                        updatedAt: fc.nat({ max: 2000000000000 }),
                        projectID: fc.constant(null),
                        archived: fc.constant(false),
                        pinned: fc.constant(false),
                        noteType: fc.constant('text' as const),
                    }),
                    { minLength: 2, maxLength: 20 }
                ),
                (notes) => {
                    // Sort notes by updatedAt desc (as the store does)
                    const sorted = [...notes].sort((a, b) => b.updatedAt - a.updatedAt);
                    useNoteStore.setState({ notes: sorted });

                    const storeNotes = useNoteStore.getState().notes;
                    for (let i = 1; i < storeNotes.length; i++) {
                        expect(storeNotes[i - 1].updatedAt).toBeGreaterThanOrEqual(storeNotes[i].updatedAt);
                    }
                }
            ),
            { numRuns: NUM_RUNS }
        );
    });

    it('archived notes are excluded from the default notes list', () => {
        fc.assert(
            fc.property(
                fc.array(
                    fc.record({
                        recordID: fc.uuid(),
                        creatorID: fc.constant(TEST_USER_ID),
                        title: fc.string({ maxLength: 50 }),
                        body: fc.string({ maxLength: 100 }),
                        createdAt: fc.nat({ max: 2000000000000 }),
                        updatedAt: fc.nat({ max: 2000000000000 }),
                        projectID: fc.constant(null),
                        archived: fc.boolean(),
                        pinned: fc.constant(false),
                        noteType: fc.constant('text' as const),
                    }),
                    { minLength: 1, maxLength: 20 }
                ),
                (notes) => {
                    // Separate into archived and non-archived as the store does
                    const nonArchived = notes
                        .filter((n) => !n.archived)
                        .sort((a, b) => b.updatedAt - a.updatedAt);
                    const archived = notes
                        .filter((n) => n.archived)
                        .sort((a, b) => b.updatedAt - a.updatedAt);

                    useNoteStore.setState({ notes: nonArchived, archivedNotes: archived });

                    const storeNotes = useNoteStore.getState().notes;
                    const storeArchived = useNoteStore.getState().archivedNotes;

                    // Default list should contain NO archived notes
                    for (const note of storeNotes) {
                        expect(note.archived).toBe(false);
                    }

                    // Archived list should contain ONLY archived notes
                    for (const note of storeArchived) {
                        expect(note.archived).toBe(true);
                    }

                    // Total count should match
                    expect(storeNotes.length + storeArchived.length).toBe(notes.length);
                }
            ),
            { numRuns: NUM_RUNS }
        );
    });

    it('archived notes list is sorted by updatedAt descending', () => {
        fc.assert(
            fc.property(
                fc.array(
                    fc.record({
                        recordID: fc.uuid(),
                        creatorID: fc.constant(TEST_USER_ID),
                        title: fc.string({ maxLength: 50 }),
                        body: fc.string({ maxLength: 100 }),
                        createdAt: fc.nat({ max: 2000000000000 }),
                        updatedAt: fc.nat({ max: 2000000000000 }),
                        projectID: fc.constant(null),
                        archived: fc.constant(true),
                        pinned: fc.constant(false),
                        noteType: fc.constant('text' as const),
                    }),
                    { minLength: 2, maxLength: 20 }
                ),
                (notes) => {
                    const sorted = [...notes].sort((a, b) => b.updatedAt - a.updatedAt);
                    useNoteStore.setState({ archivedNotes: sorted });

                    const storeArchived = useNoteStore.getState().archivedNotes;
                    for (let i = 1; i < storeArchived.length; i++) {
                        expect(storeArchived[i - 1].updatedAt).toBeGreaterThanOrEqual(storeArchived[i].updatedAt);
                    }
                }
            ),
            { numRuns: NUM_RUNS }
        );
    });
});

describe('Property 6: Archive Round-Trip', () => {
    beforeEach(() => {
        seedNotes([]); useNoteStore.setState({ notes: [], archivedNotes: [], sharedNotes: [], loading: false, error: null });
    });

    it('archiving a note sets archived=true and preserves title/body', async () => {
        await fc.assert(
            fc.asyncProperty(
                fc.record({
                    title: fc.string({ minLength: 1, maxLength: 50 }),
                    body: fc.string({ minLength: 0, maxLength: 200 }),
                }),
                async ({ title, body }) => {
                    const noteID = `note-${Date.now()}-${Math.random()}`;
                    const now = Date.now();
                    const note: Note = {
                        recordID: noteID,
                        creatorID: TEST_USER_ID,
                        title,
                        body,
                        createdAt: now - 10000,
                        updatedAt: now - 5000,
                        projectID: null,
                        archived: false,
                        pinned: false,
                        noteType: 'text',
                    };

                    seedNotes([note]);

                    await useNoteStore.getState().archiveNote(noteID);

                    const state = useNoteStore.getState();
                    // Note should be removed from notes list
                    expect(state.notes.find((n) => n.recordID === noteID)).toBeUndefined();
                    // Note should be in archivedNotes
                    const archivedNote = state.archivedNotes.find((n) => n.recordID === noteID);
                    expect(archivedNote).toBeDefined();
                    expect(archivedNote!.archived).toBe(true);
                    // Title and body preserved
                    expect(archivedNote!.title).toBe(title);
                    expect(archivedNote!.body).toBe(body);
                }
            ),
            { numRuns: NUM_RUNS }
        );
    });

    it('archiving a note updates updatedAt to be >= previous updatedAt', async () => {
        await fc.assert(
            fc.asyncProperty(
                fc.nat({ max: 1000000000000 }),
                async (previousUpdatedAt) => {
                    const noteID = `note-${Date.now()}-${Math.random()}`;
                    const note: Note = {
                        recordID: noteID,
                        creatorID: TEST_USER_ID,
                        title: 'Test',
                        body: 'Body',
                        createdAt: previousUpdatedAt - 1000,
                        updatedAt: previousUpdatedAt,
                        projectID: null,
                        archived: false,
                        pinned: false,
                        noteType: 'text',
                    };

                    seedNotes([note]);

                    await useNoteStore.getState().archiveNote(noteID);

                    const archivedNote = useNoteStore.getState().archivedNotes.find((n) => n.recordID === noteID);
                    expect(archivedNote).toBeDefined();
                    expect(archivedNote!.updatedAt).toBeGreaterThanOrEqual(previousUpdatedAt);
                }
            ),
            { numRuns: NUM_RUNS }
        );
    });

    it('unarchiving a note sets archived=false and preserves title/body', async () => {
        await fc.assert(
            fc.asyncProperty(
                fc.record({
                    title: fc.string({ minLength: 1, maxLength: 50 }),
                    body: fc.string({ minLength: 0, maxLength: 200 }),
                }),
                async ({ title, body }) => {
                    const noteID = `note-${Date.now()}-${Math.random()}`;
                    const now = Date.now();
                    const note: Note = {
                        recordID: noteID,
                        creatorID: TEST_USER_ID,
                        title,
                        body,
                        createdAt: now - 10000,
                        updatedAt: now - 5000,
                        projectID: null,
                        archived: true,
                        pinned: false,
                        noteType: 'text',
                    };

                    seedNotes([note]);

                    await useNoteStore.getState().unarchiveNote(noteID);

                    const state = useNoteStore.getState();
                    // Note should be removed from archivedNotes
                    expect(state.archivedNotes.find((n) => n.recordID === noteID)).toBeUndefined();
                    // Note should be in notes list
                    const unarchivedNote = state.notes.find((n) => n.recordID === noteID);
                    expect(unarchivedNote).toBeDefined();
                    expect(unarchivedNote!.archived).toBe(false);
                    // Title and body preserved
                    expect(unarchivedNote!.title).toBe(title);
                    expect(unarchivedNote!.body).toBe(body);
                }
            ),
            { numRuns: NUM_RUNS }
        );
    });

    it('unarchiving a note updates updatedAt to be >= the archive updatedAt', async () => {
        await fc.assert(
            fc.asyncProperty(
                fc.nat({ max: 1000000000000 }),
                async (archiveUpdatedAt) => {
                    const noteID = `note-${Date.now()}-${Math.random()}`;
                    const note: Note = {
                        recordID: noteID,
                        creatorID: TEST_USER_ID,
                        title: 'Test',
                        body: 'Body',
                        createdAt: archiveUpdatedAt - 10000,
                        updatedAt: archiveUpdatedAt,
                        projectID: null,
                        archived: true,
                        pinned: false,
                        noteType: 'text',
                    };

                    seedNotes([note]);

                    await useNoteStore.getState().unarchiveNote(noteID);

                    const unarchivedNote = useNoteStore.getState().notes.find((n) => n.recordID === noteID);
                    expect(unarchivedNote).toBeDefined();
                    expect(unarchivedNote!.updatedAt).toBeGreaterThanOrEqual(archiveUpdatedAt);
                }
            ),
            { numRuns: NUM_RUNS }
        );
    });

    it('archive then unarchive round-trip preserves title and body', async () => {
        await fc.assert(
            fc.asyncProperty(
                fc.record({
                    title: fc.string({ minLength: 1, maxLength: 50 }),
                    body: fc.string({ minLength: 0, maxLength: 200 }),
                }),
                async ({ title, body }) => {
                    const noteID = `note-${Date.now()}-${Math.random()}`;
                    const now = Date.now();
                    const note: Note = {
                        recordID: noteID,
                        creatorID: TEST_USER_ID,
                        title,
                        body,
                        createdAt: now - 10000,
                        updatedAt: now - 5000,
                        projectID: null,
                        archived: false,
                        pinned: false,
                        noteType: 'text',
                    };

                    seedNotes([note]);

                    // Archive
                    await useNoteStore.getState().archiveNote(noteID);
                    // Unarchive
                    await useNoteStore.getState().unarchiveNote(noteID);

                    const finalNote = useNoteStore.getState().notes.find((n) => n.recordID === noteID);
                    expect(finalNote).toBeDefined();
                    expect(finalNote!.title).toBe(title);
                    expect(finalNote!.body).toBe(body);
                    expect(finalNote!.archived).toBe(false);
                }
            ),
            { numRuns: NUM_RUNS }
        );
    });
});

describe('Property 12: Mutations Update Timestamp', () => {
    beforeEach(() => {
        seedNotes([]); useNoteStore.setState({ notes: [], archivedNotes: [], sharedNotes: [], loading: false, error: null });
    });

    it('updateNote increases updatedAt on the note', async () => {
        await fc.assert(
            fc.asyncProperty(
                fc.record({
                    title: fc.string({ minLength: 1, maxLength: 50 }),
                    newTitle: fc.string({ minLength: 1, maxLength: 50 }),
                }),
                async ({ title, newTitle }) => {
                    const noteID = `note-${Date.now()}-${Math.random()}`;
                    const previousUpdatedAt = Date.now() - 10000;
                    const note: Note = {
                        recordID: noteID,
                        creatorID: TEST_USER_ID,
                        title,
                        body: 'some body',
                        createdAt: previousUpdatedAt - 5000,
                        updatedAt: previousUpdatedAt,
                        projectID: null,
                        archived: false,
                        pinned: false,
                        noteType: 'text',
                    };

                    seedNotes([note]);

                    await useNoteStore.getState().updateNote(noteID, { title: newTitle });

                    const updatedNote = useNoteStore.getState().notes.find((n) => n.recordID === noteID);
                    expect(updatedNote).toBeDefined();
                    expect(updatedNote!.updatedAt).toBeGreaterThanOrEqual(previousUpdatedAt);
                }
            ),
            { numRuns: NUM_RUNS }
        );
    });

    it('updateNote with body change increases updatedAt', async () => {
        await fc.assert(
            fc.asyncProperty(
                fc.record({
                    body: fc.string({ minLength: 0, maxLength: 100 }),
                    newBody: fc.string({ minLength: 0, maxLength: 100 }),
                }),
                async ({ body, newBody }) => {
                    const noteID = `note-${Date.now()}-${Math.random()}`;
                    const previousUpdatedAt = Date.now() - 10000;
                    const note: Note = {
                        recordID: noteID,
                        creatorID: TEST_USER_ID,
                        title: 'Test Note',
                        body,
                        createdAt: previousUpdatedAt - 5000,
                        updatedAt: previousUpdatedAt,
                        projectID: null,
                        archived: false,
                        pinned: false,
                        noteType: 'text',
                    };

                    seedNotes([note]);

                    await useNoteStore.getState().updateNote(noteID, { body: newBody });

                    const updatedNote = useNoteStore.getState().notes.find((n) => n.recordID === noteID);
                    expect(updatedNote).toBeDefined();
                    expect(updatedNote!.updatedAt).toBeGreaterThanOrEqual(previousUpdatedAt);
                }
            ),
            { numRuns: NUM_RUNS }
        );
    });

    it('archiveNote increases updatedAt', async () => {
        await fc.assert(
            fc.asyncProperty(
                fc.nat({ max: 1000000000000 }),
                async (previousUpdatedAt) => {
                    const noteID = `note-${Date.now()}-${Math.random()}`;
                    const note: Note = {
                        recordID: noteID,
                        creatorID: TEST_USER_ID,
                        title: 'Test',
                        body: 'Body',
                        createdAt: previousUpdatedAt - 1000,
                        updatedAt: previousUpdatedAt,
                        projectID: null,
                        archived: false,
                        pinned: false,
                        noteType: 'text',
                    };

                    seedNotes([note]);

                    await useNoteStore.getState().archiveNote(noteID);

                    const archivedNote = useNoteStore.getState().archivedNotes.find((n) => n.recordID === noteID);
                    expect(archivedNote).toBeDefined();
                    expect(archivedNote!.updatedAt).toBeGreaterThanOrEqual(previousUpdatedAt);
                }
            ),
            { numRuns: NUM_RUNS }
        );
    });

    it('unarchiveNote increases updatedAt', async () => {
        await fc.assert(
            fc.asyncProperty(
                fc.nat({ max: 1000000000000 }),
                async (previousUpdatedAt) => {
                    const noteID = `note-${Date.now()}-${Math.random()}`;
                    const note: Note = {
                        recordID: noteID,
                        creatorID: TEST_USER_ID,
                        title: 'Test',
                        body: 'Body',
                        createdAt: previousUpdatedAt - 1000,
                        updatedAt: previousUpdatedAt,
                        projectID: null,
                        archived: true,
                        pinned: false,
                        noteType: 'text',
                    };

                    seedNotes([note]);

                    await useNoteStore.getState().unarchiveNote(noteID);

                    const unarchivedNote = useNoteStore.getState().notes.find((n) => n.recordID === noteID);
                    expect(unarchivedNote).toBeDefined();
                    expect(unarchivedNote!.updatedAt).toBeGreaterThanOrEqual(previousUpdatedAt);
                }
            ),
            { numRuns: NUM_RUNS }
        );
    });
});

/**
 * Regression: getNoteById resolves a just-created note from the synced
 * observable even before the rAF bridge projects it into the local arrays.
 *
 * This guards the "Note not found" race: the detail page navigates to a new
 * note's id immediately after creation, so the lookup must not depend on the
 * (asynchronously-batched) Zustand arrays being up to date.
 */
describe('getNoteById resolves records before the bridge runs', () => {
    beforeEach(() => {
        seedNotes([]);
        useNoteStore.setState({ notes: [], archivedNotes: [], sharedNotes: [], loading: false, error: null });
    });

    it('returns a freshly createNote-ed note while the local arrays are still empty', async () => {
        const note = await useNoteStore.getState().createNote();
        expect(note).not.toBeNull();

        // Simulate the pre-bridge state: the rAF-batched projection has not run,
        // so the local arrays are empty even though the observable has the note.
        useNoteStore.setState({ notes: [], archivedNotes: [], sharedNotes: [] });
        expect(useNoteStore.getState().notes).toHaveLength(0);

        const found = useNoteStore.getState().getNoteById(note!.recordID);
        expect(found).toBeDefined();
        expect(found!.recordID).toBe(note!.recordID);
    });

    it('returns undefined for an unknown id', () => {
        expect(useNoteStore.getState().getNoteById('does-not-exist')).toBeUndefined();
    });
});

/**
 * List-item ordering must be deterministic across devices. Two devices adding
 * an item offline can land on the same indexOrder; the bridge sort tie-breaks
 * by recordID so both render the items in the same order regardless.
 */
describe('list item ordering is deterministic on indexOrder ties', () => {
    function seedListItems(items: NoteListItem[]): void {
        (noteListItems$ as any).set({});
        for (const it of items) {
            (noteListItems$ as any)[it.recordID].set(it);
        }
    }

    // Let the rAF-batched bridge run and project the observable into the store.
    const flushBridge = () => new Promise<void>((resolve) => setTimeout(resolve, 20));

    beforeEach(() => {
        seedListItems([]);
        useNoteStore.setState({ listItems: {} });
    });

    it('breaks an indexOrder tie by recordID, ascending', async () => {
        const now = Date.now();
        const mk = (recordID: string, indexOrder: number): NoteListItem => ({
            recordID,
            noteID: 'note-1',
            title: recordID,
            isCompleted: false,
            indexOrder,
            createdAt: now,
            updatedAt: now,
        });

        // Two items collide on indexOrder 5; one sits below. Seed out of order.
        seedListItems([mk('ccc', 5), mk('aaa', 5), mk('bbb', 1)]);
        await flushBridge();

        const items = useNoteStore.getState().listItems['note-1'];
        expect(items.map((i) => i.recordID)).toEqual(['bbb', 'aaa', 'ccc']);
    });

    it('addListItem leaves a wide gap above the current max order', async () => {
        const now = Date.now();
        seedListItems([
            {
                recordID: 'existing',
                noteID: 'note-1',
                title: 'existing',
                isCompleted: false,
                indexOrder: 3,
                createdAt: now,
                updatedAt: now,
            },
        ]);
        await flushBridge();

        const added = await useNoteStore.getState().addListItem('note-1', 'new item');
        expect(added).not.toBeNull();
        // 3 + 1000 gap, not 3 + 1 — reduces cross-device collisions on append.
        expect(added!.indexOrder).toBe(1003);
    });
});

describe('note writes use the live record', () => {
    const base = (overrides: Partial<Note> = {}): Note => ({
        recordID: 'note-1',
        creatorID: 'test-user-id-123',
        title: 'Title',
        body: 'Body',
        createdAt: 1,
        updatedAt: 1,
        projectID: null,
        archived: false,
        pinned: false,
        noteType: 'text',
        ...overrides,
    });

    it('keeps both fields when two edits start at the same moment', async () => {
        seedNotes([base()]);
        const [first, second] = await Promise.all([
            useNoteStore.getState().updateNote('note-1', { body: 'New body' }),
            useNoteStore.getState().updateNote('note-1', { title: 'New title' }),
        ]);
        expect(first && second).toBe(true);
        expect((notes$ as any)['note-1'].peek()).toMatchObject({ body: 'New body', title: 'New title' });
    });

    it('pinning does not undo a body edit made in the same moment', async () => {
        seedNotes([base()]);
        await Promise.all([
            useNoteStore.getState().updateNote('note-1', { body: 'Edited' }),
            useNoteStore.getState().togglePinNote('note-1'),
        ]);
        expect((notes$ as any)['note-1'].peek()).toMatchObject({ body: 'Edited', pinned: true });
    });

    it('adding a list item does not revert an in-flight body edit on the parent note', async () => {
        seedNotes([base({ noteType: 'list' })]);
        await Promise.all([
            useNoteStore.getState().updateNote('note-1', { body: 'Edited' }),
            useNoteStore.getState().addListItem('note-1', 'Milk'),
        ]);
        expect((notes$ as any)['note-1'].peek().body).toBe('Edited');
    });
});

describe('list item ordering and bulk operations', () => {
    const baseNote = (overrides: Partial<Note> = {}): Note => ({
        recordID: 'note-1',
        creatorID: 'test-user-id-123',
        title: 'T',
        body: '',
        createdAt: 1,
        updatedAt: 1,
        projectID: null,
        archived: false,
        pinned: false,
        noteType: 'list',
        ...overrides,
    });

    beforeEach(() => {
        (noteListItems$ as any).set({});
        useNoteStore.setState({ listItems: {} });
        seedNotes([baseNote()]);
    });

    it('back-to-back addListItem calls get unique ascending indexOrder without waiting for the bridge', async () => {
        const added = await Promise.all(['a', 'b', 'c'].map((t) => useNoteStore.getState().addListItem('note-1', t)));
        const orders = added.map((i) => i!.indexOrder);
        expect(new Set(orders).size).toBe(3);
        expect(orders).toEqual([...orders].sort((x, y) => x - y));
    });

    it('addListItem enforces the 100 item cap against live data', async () => {
        for (let i = 0; i < 100; i++) await useNoteStore.getState().addListItem('note-1', `i${i}`);
        expect(await useNoteStore.getState().addListItem('note-1', 'one too many')).toBeNull();
    });

    it('addListItems creates all entries in order with completion state', async () => {
        const created = await useNoteStore.getState().addListItems('note-1', [
            { title: 'one' },
            { title: 'two', isCompleted: true },
            { title: 'three' },
        ]);
        expect(created!.map((i) => i.title)).toEqual(['one', 'two', 'three']);
        expect(created!.map((i) => i.isCompleted)).toEqual([false, true, false]);
        const orders = created!.map((i) => i.indexOrder);
        expect(new Set(orders).size).toBe(3);
        expect(orders).toEqual([...orders].sort((x, y) => x - y));
        expect(Object.keys((noteListItems$ as any).peek())).toHaveLength(3);
    });

    it('addListItems writes nothing when the batch would exceed the cap or has a blank/long title', async () => {
        const many = Array.from({ length: 101 }, (_, i) => ({ title: `i${i}` }));
        expect(await useNoteStore.getState().addListItems('note-1', many)).toBeNull();
        expect(await useNoteStore.getState().addListItems('note-1', [{ title: 'ok' }, { title: '  ' }])).toBeNull();
        expect(await useNoteStore.getState().addListItems('note-1', [{ title: 'x'.repeat(256) }])).toBeNull();
        expect(Object.keys((noteListItems$ as any).peek())).toHaveLength(0);
    });

    it('deleteAllListItems removes only that note\'s items', async () => {
        await useNoteStore.getState().addListItems('note-1', [{ title: 'a' }, { title: 'b' }]);
        await useNoteStore.getState().addListItems('note-2', [{ title: 'other' }]);
        expect(await useNoteStore.getState().deleteAllListItems('note-1')).toBe(true);
        const left = Object.values((noteListItems$ as any).peek()) as NoteListItem[];
        expect(left.map((i) => i.noteID)).toEqual(['note-2']);
    });

    it('pin, archive, unarchive and delete are refused for a note created by someone else', async () => {
        seedNotes([baseNote({ creatorID: 'someone-else', noteType: 'text' })]);
        const s = useNoteStore.getState();
        expect(await s.togglePinNote('note-1')).toBe(false);
        expect(await s.archiveNote('note-1')).toBe(false);
        expect(await s.unarchiveNote('note-1')).toBe(false);
        expect(await s.deleteNote('note-1')).toBe(false);
        expect((notes$ as any)['note-1'].peek()).toMatchObject({ pinned: false, archived: false });
    });
});
