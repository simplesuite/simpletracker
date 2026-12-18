import { create } from 'zustand';
import { v4 as uuidv4 } from 'uuid';
import { observe, type Observable } from '@legendapp/state';
import { getSupabase, getCurrentUserId } from '../runtime';
import { syncedTable } from '../legend/syncedTable';
import {
    waitForPersistenceReady,
    waitForWritesToSettle,
    clearSyncError,
    writeErrorMessage,
    type WriteResult,
} from '../legend/syncWrites';
import { isNoteSharedLocally, lookupUserByID } from '../lib/sharing';
import { validateNoteTitle } from '../lib/validation';
import { useOfflineStore } from './offlineStore';
import { useProjectStore } from './projectStore';
import { ensureSession } from '../lib/ensureSession';
import type { Note, NoteShared, NoteListItem } from '../types/index';

// ─── Synced observables (Legend-State) ──────────────────────────────────────
// RLS returns own notes + directly-shared notes + shared-project notes, so we sync the whole visible set
// into one observable and derive the notes/sharedNotes/archivedNotes buckets in
// the bridge below. List items are their own collection.

export const notes$: Observable<Record<string, Note>> = syncedTable<Note>({
    collection: 'notes',
    persistName: 'st_notes',
    // A note saved into a project that another device has since deleted is kept:
    // it is detached from the project and saved again, instead of being discarded.
    onOrphaned: (input) => {
        const record = notes$[input.recordID];
        if (!record?.peek?.()) return false;
        record.assign({ projectID: null, updatedAt: Date.now() } as any);
        return true;
    },
});

export const noteListItems$ = syncedTable<NoteListItem>({
    collection: 'notes_listitems',
    persistName: 'st_note_listitems',
});

interface NoteStore {
    notes: Note[];
    archivedNotes: Note[];
    sharedNotes: Note[];
    listItems: Record<string, NoteListItem[]>; // keyed by noteID
    loading: boolean;
    error: string | null;

    fetchNotes: () => Promise<void>;
    fetchArchivedNotes: () => Promise<void>;
    /**
     * Read a single note straight from the synced observable (the source of
     * truth) rather than the rAF-batched arrays. Returns a just-created note
     * immediately, before the bridge projects it into `notes`, which avoids the
     * "Note not found" race when navigating to a new note's detail page right
     * after creating it.
     */
    getNoteById: (id: string) => Note | undefined;
    createNote: (projectID?: string | null, noteType?: 'text' | 'list') => Promise<Note | null>;
    updateNote: (id: string, fields: Partial<Pick<Note, 'title' | 'body' | 'projectID' | 'noteType'>>) => Promise<boolean>;
    togglePinNote: (id: string) => Promise<boolean>;
    archiveNote: (id: string) => Promise<boolean>;
    unarchiveNote: (id: string) => Promise<boolean>;
    deleteNote: (id: string) => Promise<boolean>;
    shareNote: (noteID: string, userID: string) => Promise<boolean>;
    unshareNote: (noteID: string, sharedToID: string) => Promise<boolean>;
    getSharesForNote: (noteID: string) => Promise<NoteShared[]>;
    /** Like getSharesForNote but returns null when the lookup failed, so callers can tell "failed" from "not shared". */
    loadSharesForNote: (noteID: string) => Promise<NoteShared[] | null>;

    // List item operations
    fetchListItems: (noteID: string) => Promise<void>;
    addListItem: (noteID: string, title: string) => Promise<NoteListItem | null>;
    /**
     * Add several items in one synchronous pass (unique, ascending indexOrder) and settle once.
     * All-or-nothing: on any failure the items it created are removed again and null is returned.
     */
    addListItems: (noteID: string, entries: { title: string; isCompleted?: boolean }[]) => Promise<NoteListItem[] | null>;
    /** Delete every list item of a note in one pass. Returns false (and reports via `error`) on failure. */
    deleteAllListItems: (noteID: string) => Promise<boolean>;
    toggleListItem: (itemID: string) => Promise<boolean>;
    updateListItemTitle: (itemID: string, title: string) => Promise<boolean>;
    deleteListItem: (itemID: string) => Promise<boolean>;
    reorderListItems: (noteID: string, reorderedItems: NoteListItem[]) => Promise<boolean>;
}

/** Helper: current user's recordID. */
function currentUserID(): string {
    return getCurrentUserId();
}

/** Helper: is this note shared (needs connectivity to write)? */
function noteIsShared(note: Note): boolean {
    const uid = currentUserID();
    const sharedNoteIDs = new Set(useNoteStore.getState().sharedNotes.map((n) => n.recordID));
    const sharedProjectIDs = useProjectStore.getState().sharedProjectIDs;
    return isNoteSharedLocally(
        note.recordID,
        note.creatorID,
        note.projectID,
        uid,
        sharedNoteIDs,
        sharedProjectIDs
    );
}

/** Live list items of a note, read from the synced observable (the zustand map lags by a frame). */
function liveListItems(noteID: string): NoteListItem[] {
    return Object.values(noteListItems$.peek() || {}).filter((i) => i && i.noteID === noteID) as NoteListItem[];
}

const NOT_OWNER_ERROR = 'Only the note owner can do this.';

/** Pin, archive and delete change the owner's single shared row, so only the creator may do them. */
function notCreator(note: Note | undefined): boolean {
    return !!note && note.creatorID !== currentUserID();
}

/** Find a note across all local buckets. */
function findNote(id: string): Note | undefined {
    // Read the live record first: the Zustand buckets are filled from it a frame
    // later, and a stale copy must never be the base for a write.
    const live = notes$[id]?.peek?.() as Note | undefined;
    if (live) return live;
    const s = useNoteStore.getState();
    return [...s.notes, ...s.sharedNotes, ...s.archivedNotes].find((n) => n.recordID === id);
}

// ─── Write-settlement helpers (see legend/syncWrites) ───────────────────────
const waitForNotesPersistenceReady = () => waitForPersistenceReady(notes$);
const waitForNoteWritesToSettle = () => waitForWritesToSettle(notes$);
const waitForListItemWritesToSettle = () => waitForWritesToSettle(noteListItems$);

function setNoteWriteError(
    set: (state: { error: string }) => void,
    action: string,
    result: WriteResult
): void {
    set({ error: writeErrorMessage(action, result) });
}

export const useNoteStore = create<NoteStore>((set, get) => ({
    notes: [],
    archivedNotes: [],
    sharedNotes: [],
    listItems: {},
    loading: false,
    error: null,

    // Reads are now driven by the synced observable + the observe() bridge below.
    // fetchNotes simply activates syncing (get()) — the bridge keeps state fresh.
    fetchNotes: async () => {
        notes$.get();
    },

    fetchArchivedNotes: async () => {
        notes$.get();
    },

    getNoteById: (id) => {
        // Prefer the already-projected local buckets (keeps reference identity
        // for records the bridge has processed), then fall back to peeking the
        // observable for a record written this frame but not yet bridged.
        const s = get();
        const fromState = [...s.notes, ...s.sharedNotes, ...s.archivedNotes].find((n) => n.recordID === id);
        if (fromState) return fromState;
        const fromObservable = notes$[id]?.peek?.();
        return (fromObservable as Note | undefined) || undefined;
    },

    createNote: async (projectID, noteType) => {
        const uid = currentUserID();
        await waitForNotesPersistenceReady();
        const now = Date.now();
        const newNote: Note = {
            recordID: uuidv4(),
            creatorID: uid,
            title: '',
            body: '',
            createdAt: now,
            updatedAt: now,
            projectID: projectID || null,
            archived: false,
            pinned: false,
            noteType: noteType || 'text',
        };

        // Shared project creation still requires connectivity (multi-user state).
        const sharedProjectIDs = useProjectStore.getState().sharedProjectIDs;
        const shared = projectID ? sharedProjectIDs.has(projectID) : false;
        if (shared && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return null;
        }

        // Single local write — Legend-State persists + uploads (offline-safe).
        clearSyncError(notes$);
        notes$[newNote.recordID].set(newNote as any);
        const saved = await waitForNoteWritesToSettle();
        if (!saved.saved) setNoteWriteError(set, 'create note', saved);
        else set({ error: null });
        return newNote;
    },

    updateNote: async (id, fields) => {
        if (fields.title !== undefined) {
            const validation = validateNoteTitle(fields.title);
            if (!validation.valid) {
                set({ error: validation.error || 'Invalid title' });
                return false;
            }
        }

        const note = findNote(id);
        if (!note) {
            set({ error: 'Note not found' });
            return false;
        }

        if (noteIsShared(note) && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return false;
        }

        const payload = { ...fields, updatedAt: Date.now() };
        clearSyncError(notes$);
        notes$[id].assign(payload as any);
        const saved = await waitForNoteWritesToSettle();
        if (!saved.saved) {
            setNoteWriteError(set, 'save note', saved);
            return false;
        }
        set({ error: null });
        return true;
    },

    togglePinNote: async (id) => {
        const note = findNote(id);
        if (!note) {
            set({ error: 'Note not found' });
            return false;
        }

        if (notCreator(note)) {
            set({ error: NOT_OWNER_ERROR });
            return false;
        }

        if (noteIsShared(note) && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return false;
        }

        clearSyncError(notes$);
        notes$[id].assign({ pinned: !note.pinned, updatedAt: Date.now() } as any);
        const saved = await waitForNoteWritesToSettle();
        if (!saved.saved) {
            setNoteWriteError(set, 'update note', saved);
            return false;
        }
        set({ error: null });
        return true;
    },

    archiveNote: async (id) => {
        const note = findNote(id);
        if (!note) {
            set({ error: 'Note not found' });
            return false;
        }

        if (notCreator(note)) {
            set({ error: NOT_OWNER_ERROR });
            return false;
        }

        if (noteIsShared(note) && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return false;
        }

        clearSyncError(notes$);
        notes$[id].assign({ archived: true, updatedAt: Date.now() } as any);
        const saved = await waitForNoteWritesToSettle();
        if (!saved.saved) {
            setNoteWriteError(set, 'archive note', saved);
            return false;
        }
        set({ error: null });
        return true;
    },

    unarchiveNote: async (id) => {
        const note = findNote(id);
        if (!note) {
            set({ error: 'Note not found' });
            return false;
        }

        if (notCreator(note)) {
            set({ error: NOT_OWNER_ERROR });
            return false;
        }

        if (noteIsShared(note) && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return false;
        }

        clearSyncError(notes$);
        notes$[id].assign({ archived: false, updatedAt: Date.now() } as any);
        const saved = await waitForNoteWritesToSettle();
        if (!saved.saved) {
            setNoteWriteError(set, 'unarchive note', saved);
            return false;
        }
        set({ error: null });
        return true;
    },

    deleteNote: async (id) => {
        const note = findNote(id);

        if (notCreator(note)) {
            set({ error: NOT_OWNER_ERROR });
            return false;
        }

        if (note && noteIsShared(note) && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return false;
        }

        // Single delete. The DB ON DELETE CASCADE removes notes_listitems rows,
        // and those deletions replicate back down — no per-child delete loop.
        clearSyncError(notes$);
        notes$[id].delete();

        // Drop any locally-synced list items for this note from their observable
        // so they don't linger in local persistence before the cascade round-trips.
        const items = noteListItems$.get() || {};
        for (const itemID of Object.keys(items)) {
            if (items[itemID]?.noteID === id) {
                noteListItems$[itemID].delete();
            }
        }

        // Wait for the note DELETE to settle so callers do not navigate away or
        // report success while the server row is still present or the request
        // has failed.
        const deleted = await waitForNoteWritesToSettle();
        if (!deleted.saved) {
            setNoteWriteError(set, 'delete note', deleted);
            return false;
        }
        set({ error: null });
        return true;
    },

    // ─── Sharing (multi-user; requires connectivity — direct Supabase) ──────

    shareNote: async (noteID, userID) => {
        try {
            await ensureSession();
            const uid = currentUserID();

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
                .from('notes_shared')
                .select('recordID')
                .eq('noteID', noteID)
                .eq('sharedToID', user.recordID);

            if (existing && existing.length > 0) {
                set({ error: 'Already shared with this user' });
                return false;
            }

            const shareRecord: NoteShared = {
                recordID: uuidv4(),
                noteID,
                creatorID: uid,
                sharedToID: user.recordID,
            };

            const { error } = await getSupabase().from('notes_shared').insert(shareRecord);
            if (error) {
                // Unique-violation (23505): a concurrent/duplicate share won the
                // race (check-then-insert is not atomic). Report it as the
                // already-shared case so a unique index on (noteID, sharedToID)
                // closes the race cleanly instead of showing a raw DB error.
                if ((error as { code?: string }).code === '23505') {
                    set({ error: 'Already shared with this user' });
                    return false;
                }
                set({ error: error.message });
                return false;
            }

            set({ error: null });
            return true;
        } catch (err: any) {
            set({ error: err.message || 'Failed to share note' });
            return false;
        }
    },

    unshareNote: async (noteID, sharedToID) => {
        try {
            await ensureSession();
            const { error } = await getSupabase()
                .from('notes_shared')
                .delete()
                .eq('noteID', noteID)
                .eq('sharedToID', sharedToID);

            if (error) {
                set({ error: error.message });
                return false;
            }

            set({ error: null });
            return true;
        } catch (err: any) {
            set({ error: err.message || 'Failed to unshare note' });
            return false;
        }
    },

    getSharesForNote: async (noteID) => {
        try {
            await ensureSession();
            const { data, error } = await getSupabase()
                .from('notes_shared')
                .select('*')
                .eq('noteID', noteID);

            if (error) {
                set({ error: error.message });
                return [];
            }
            return (data || []) as NoteShared[];
        } catch (err: any) {
            set({ error: err.message || 'Failed to get shares' });
            return [];
        }
    },

    loadSharesForNote: async (noteID) => {
        try {
            await ensureSession();
            const { data, error } = await getSupabase()
                .from('notes_shared')
                .select('*')
                .eq('noteID', noteID);

            if (error) {
                set({ error: error.message });
                return null;
            }
            return (data || []) as NoteShared[];
        } catch (err: any) {
            set({ error: err.message || 'Failed to get shares' });
            return null;
        }
    },

    // ─── List item operations ───────────────────────────────────────────────
    // List items sync via noteListItems$. fetchListItems just activates syncing;
    // the bridge groups them by noteID into the store's listItems map.

    fetchListItems: async (_noteID) => {
        noteListItems$.get();
    },

    addListItem: async (noteID, title) => {
        if (title.length > 255) {
            set({ error: 'List item must not exceed 255 characters' });
            return null;
        }

        // Read the live observable: the zustand map is refreshed a frame later, so
        // back-to-back adds would otherwise see a stale max/count.
        const existing = liveListItems(noteID);
        if (existing.length >= 100) {
            set({ error: 'Maximum of 100 items per list reached' });
            return null;
        }

        const parentNote = findNote(noteID);
        if (parentNote && noteIsShared(parentNote) && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return null;
        }

        const now = Date.now();
        // Order with a wide gap above the current max so two devices appending
        // offline are very unlikely to land on the same indexOrder; the bridge
        // sort also tie-breaks deterministically by recordID so any residual tie
        // still renders identically on every device. (A real guarantee needs a
        // server-assigned fractional order; this removes the common collision.)
        const maxOrder = existing.reduce((max, item) => Math.max(max, item.indexOrder), 0);
        const newItem: NoteListItem = {
            recordID: uuidv4(),
            noteID,
            title: title.trim(),
            isCompleted: false,
            indexOrder: maxOrder + 1000,
            createdAt: now,
            updatedAt: now,
        };

        clearSyncError(noteListItems$);
        noteListItems$[newItem.recordID].set(newItem as any);

        // Bump parent note's updatedAt
        if (parentNote) {
            notes$[noteID].assign({ updatedAt: now } as any);
        }

        const saved = await waitForListItemWritesToSettle();
        if (!saved.saved) {
            setNoteWriteError(set, 'add list item', saved);
            return null;
        }
        set({ error: null });
        return newItem;
    },

    addListItems: async (noteID, entries) => {
        const titles = entries.map((e) => e.title.trim());
        if (titles.some((t) => !t)) {
            set({ error: 'List items cannot be blank' });
            return null;
        }
        if (titles.some((t) => t.length > 255)) {
            set({ error: 'List item must not exceed 255 characters' });
            return null;
        }
        const existing = liveListItems(noteID);
        if (existing.length + titles.length > 100) {
            set({ error: 'Maximum of 100 items per list reached' });
            return null;
        }
        const parentNote = findNote(noteID);
        if (parentNote && noteIsShared(parentNote) && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return null;
        }

        const now = Date.now();
        let order = existing.reduce((max, item) => Math.max(max, item.indexOrder), 0);
        const created: NoteListItem[] = entries.map((entry, i) => {
            order += 1000;
            return {
                recordID: uuidv4(),
                noteID,
                title: titles[i],
                isCompleted: !!entry.isCompleted,
                indexOrder: order,
                createdAt: now,
                updatedAt: now,
            };
        });

        clearSyncError(noteListItems$);
        for (const item of created) noteListItems$[item.recordID].set(item as any);
        if (parentNote) notes$[noteID].assign({ updatedAt: now } as any);

        const saved = await waitForListItemWritesToSettle();
        if (!saved.saved) {
            for (const item of created) noteListItems$[item.recordID].delete();
            await waitForListItemWritesToSettle();
            setNoteWriteError(set, 'add list items', saved);
            return null;
        }
        set({ error: null });
        return created;
    },

    deleteAllListItems: async (noteID) => {
        const parentNote = findNote(noteID);
        if (parentNote && noteIsShared(parentNote) && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return false;
        }
        clearSyncError(noteListItems$);
        for (const item of liveListItems(noteID)) noteListItems$[item.recordID].delete();
        const saved = await waitForListItemWritesToSettle();
        if (!saved.saved) {
            setNoteWriteError(set, 'delete list items', saved);
            return false;
        }
        set({ error: null });
        return true;
    },

    toggleListItem: async (itemID) => {
        const item = (noteListItems$.get() || {})[itemID];
        if (!item) {
            set({ error: 'List item not found' });
            return false;
        }

        const parentNote = findNote(item.noteID);
        if (parentNote && noteIsShared(parentNote) && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return false;
        }

        clearSyncError(noteListItems$);
        noteListItems$[itemID].assign({
            isCompleted: !item.isCompleted,
            updatedAt: Date.now(),
        } as any);
        const saved = await waitForListItemWritesToSettle();
        if (!saved.saved) {
            setNoteWriteError(set, 'update list item', saved);
            return false;
        }
        set({ error: null });
        return true;
    },

    updateListItemTitle: async (itemID, title) => {
        if (title.length > 255) {
            set({ error: 'List item must not exceed 255 characters' });
            return false;
        }

        const item = (noteListItems$.get() || {})[itemID];
        if (!item) {
            set({ error: 'List item not found' });
            return false;
        }

        const parentNote = findNote(item.noteID);
        if (parentNote && noteIsShared(parentNote) && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return false;
        }

        clearSyncError(noteListItems$);
        noteListItems$[itemID].assign({ title, updatedAt: Date.now() } as any);
        const saved = await waitForListItemWritesToSettle();
        if (!saved.saved) {
            setNoteWriteError(set, 'update list item', saved);
            return false;
        }
        set({ error: null });
        return true;
    },

    deleteListItem: async (itemID) => {
        const item = (noteListItems$.get() || {})[itemID];
        if (!item) {
            set({ error: 'List item not found' });
            return false;
        }

        const parentNote = findNote(item.noteID);
        if (parentNote && noteIsShared(parentNote) && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return false;
        }

        clearSyncError(noteListItems$);
        noteListItems$[itemID].delete();
        const saved = await waitForListItemWritesToSettle();
        if (!saved.saved) {
            setNoteWriteError(set, 'delete list item', saved);
            return false;
        }
        set({ error: null });
        return true;
    },

    reorderListItems: async (noteID, reorderedItems) => {
        const parentNote = findNote(noteID);
        if (parentNote && noteIsShared(parentNote) && !useOfflineStore.getState().isOnline) {
            set({ error: 'Shared items require an internet connection' });
            return false;
        }

        // Explicit reorder sets a dense 1..N order, overriding the wide-gap
        // append ordering with the user's intended sequence.
        const now = Date.now();
        clearSyncError(noteListItems$);
        reorderedItems.forEach((item, index) => {
            const existing = (noteListItems$.get() || {})[item.recordID];
            if (existing) {
                noteListItems$[item.recordID].set({
                    ...existing,
                    indexOrder: index + 1,
                    updatedAt: now,
                } as any);
            }
        });

        const saved = await waitForListItemWritesToSettle();
        if (!saved.saved) {
            setNoteWriteError(set, 'reorder list items', saved);
            return false;
        }
        set({ error: null });
        return true;
    },
}));

// ─── Bridge: synced observables → Zustand state ─────────────────────────────
// Keeps the existing `useNoteStore(s => s.notes)` selector contract working by
// projecting the observable data into the store's arrays whenever it changes.
// Derives the three buckets from a single synced `notes$` set:
//   - notes:         own, non-archived
//   - sharedNotes:   creator != me, non-archived
//   - archivedNotes: own, archived
// Pinned-first then most-recent sort mirrors the previous behavior.

function sortNotes(a: Note, b: Note): number {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
}

// Use rAF batching to prevent rapid re-execution during React render cycles
let notesBatchPending = false;
let listItemsBatchPending = false;

function processNotesUpdate() {
    notesBatchPending = false;
    const byId = notes$.get() || {};
    const all = Object.values(byId).filter(Boolean) as Note[];
    const uid = getCurrentUserId();

    const notes: Note[] = [];
    const sharedNotes: Note[] = [];
    const archivedNotes: Note[] = [];

    for (const n of all) {
        const mine = n.creatorID === uid;
        if (mine && n.archived) {
            archivedNotes.push(n);
        } else if (mine) {
            notes.push(n);
        } else if (!n.archived) {
            // Shared with me (creator is someone else), non-archived
            sharedNotes.push(n);
        }
    }

    notes.sort(sortNotes);
    sharedNotes.sort(sortNotes);
    archivedNotes.sort((a, b) => b.updatedAt - a.updatedAt);

    useNoteStore.setState({ notes, sharedNotes, archivedNotes });
}

function processListItemsUpdate() {
    listItemsBatchPending = false;
    const byId = noteListItems$.get() || {};
    const items = Object.values(byId).filter(Boolean) as NoteListItem[];

    const grouped: Record<string, NoteListItem[]> = {};
    for (const item of items) {
        (grouped[item.noteID] ||= []).push(item);
    }
    for (const noteID of Object.keys(grouped)) {
        // Sort by indexOrder, then recordID as a stable, device-independent
        // tie-break so two items that collided on indexOrder still order the
        // same everywhere.
        grouped[noteID].sort((a, b) =>
            a.indexOrder !== b.indexOrder
                ? a.indexOrder - b.indexOrder
                : a.recordID < b.recordID ? -1 : a.recordID > b.recordID ? 1 : 0
        );
    }

    useNoteStore.setState({ listItems: grouped });
}

observe(() => {
    // Read the observable here so Legend-State tracks remote/local changes.
    void notes$.get();
    if (!notesBatchPending) {
        notesBatchPending = true;
        requestAnimationFrame(processNotesUpdate);
    }
});

observe(() => {
    // Read the observable here so Legend-State tracks remote/local changes.
    void noteListItems$.get();
    if (!listItemsBatchPending) {
        listItemsBatchPending = true;
        requestAnimationFrame(processListItemsUpdate);
    }
});
