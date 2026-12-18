import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Easing, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import type { RouteProp } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useNoteStore, useProjectStore } from '@simpletracker/core';
import { Button, Card, Checkbox, Dialog, Pill, Snackbar, Text, TextField, getUiTheme } from '@simpletracker/ui';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { RootStackParamList } from '../navigation/types';
import { ShareNoteDialog } from '../components/ShareNoteDialog';
import { ChecklistDragHandle, useChecklistDrag } from '../components/ChecklistDrag';
import { moveItem } from '../lib/checklistReorder';
import { checklistToText, textToChecklistEntries } from '../lib/checklistConvert';
import { MarkdownPreview } from '../components/MarkdownPreview';
import { useAuthStore } from '../store/authStore';
import { useThemeStore } from '../store/themeStore';

const collapseKey = (noteId: string) => `simpletracker.note.${noteId}.completedCollapsed`;

type BodyMode = 'edit' | 'preview';

const MAX_TITLE_LENGTH = 255;

/**
 * Title field of one checklist row. Keeps the text in local state and reports it to the
 * parent only as a draft; the store is written on blur, submit or after a typing pause.
 */
function ChecklistTitleField({ itemID, title, label, inputClassName, className, onDraft, onCommit }: {
    itemID: string;
    title: string;
    label: string;
    inputClassName?: string;
    className?: string;
    onDraft: (itemID: string, text: string) => void;
    onCommit: (itemID: string, text: string, final: boolean) => void;
}) {
    const [text, setText] = useState(title);
    const textRef = useRef(title);
    const focusedRef = useRef(false);
    const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const commitRef = useRef(onCommit);
    commitRef.current = onCommit;

    useEffect(() => {
        if (!focusedRef.current) {
            textRef.current = title;
            setText(title);
        }
    }, [title]);

    // Row going away (completed, deleted, screen closed): write any pending edit.
    useEffect(() => () => {
        clearTimeout(timerRef.current);
        commitRef.current(itemID, textRef.current, true);
    }, [itemID]);

    const commit = (final: boolean) => {
        clearTimeout(timerRef.current);
        onCommit(itemID, textRef.current, final);
    };

    return (
        <TextField
            value={text}
            onChangeText={(next) => {
                textRef.current = next;
                setText(next);
                onDraft(itemID, next);
                clearTimeout(timerRef.current);
                timerRef.current = setTimeout(() => commit(false), 1000);
            }}
            onFocus={() => { focusedRef.current = true; }}
            onBlur={() => { focusedRef.current = false; commit(true); }}
            onSubmitEditing={() => commit(true)}
            maxLength={255}
            accessibilityLabel={label}
            borderless
            inputClassName={inputClassName}
            className={className}
        />
    );
}

/**
 * Segmented "slider" that toggles the markdown body between an editor and a
 * rendered preview. The active pill slides between the two options.
 */
function MarkdownModeToggle({ mode, onChange, tokens }: { mode: BodyMode; onChange: (mode: BodyMode) => void; tokens: ReturnType<typeof getUiTheme> }) {
    const [trackWidth, setTrackWidth] = useState(0);
    const slide = useRef(new Animated.Value(mode === 'edit' ? 0 : 1)).current;

    useEffect(() => {
        Animated.timing(slide, {
            toValue: mode === 'edit' ? 0 : 1,
            duration: 180,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
        }).start();
    }, [mode, slide]);

    const options: { value: BodyMode; label: string; icon: keyof typeof MaterialCommunityIcons.glyphMap }[] = [
        { value: 'edit', label: 'Edit', icon: 'pencil-outline' },
        { value: 'preview', label: 'Preview', icon: 'eye-outline' },
    ];
    const segmentWidth = trackWidth > 0 ? (trackWidth - 8) / options.length : 0;
    const translateX = slide.interpolate({ inputRange: [0, 1], outputRange: [0, segmentWidth] });

    return (
        <View
            className="flex-row rounded-full p-1"
            style={{ backgroundColor: tokens.surfaceVariant }}
            onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)}
        >
            {segmentWidth > 0 ? (
                <Animated.View
                    pointerEvents="none"
                    style={{
                        position: 'absolute',
                        top: 4,
                        bottom: 4,
                        left: 4,
                        width: segmentWidth,
                        borderRadius: 999,
                        backgroundColor: tokens.primary,
                        transform: [{ translateX }],
                    }}
                />
            ) : null}
            {options.map((option) => {
                const active = mode === option.value;
                return (
                    <Pressable
                        key={option.value}
                        onPress={() => onChange(option.value)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={`${option.label} note`}
                        className="flex-1 flex-row items-center justify-center gap-1.5 py-1.5"
                    >
                        <MaterialCommunityIcons name={option.icon} size={16} color={active ? tokens.onPrimary : tokens.onSurfaceVariant} />
                        <Text style={{ color: active ? tokens.onPrimary : tokens.onSurfaceVariant, fontWeight: '600' }}>{option.label}</Text>
                    </Pressable>
                );
            })}
        </View>
    );
}

export function NoteDetailScreen() {
    // Detail screens sit above the tab bar, so only the device inset is needed.
    const tabBarHeight = useSafeAreaInsets().bottom;
    const { height: windowHeight } = useWindowDimensions();
    const { effectiveTheme } = useThemeStore();
    const theme = getUiTheme(effectiveTheme);
    const route = useRoute<RouteProp<RootStackParamList, 'NoteDetail'>>();
    const navigation = useNavigation();
    const { id } = route.params;
    const userId = useAuthStore((state) => state.userId);
    const note = useNoteStore((state) => state.notes.find((item) => item.recordID === id) ?? state.archivedNotes.find((item) => item.recordID === id) ?? state.sharedNotes.find((item) => item.recordID === id));
    const updateNote = useNoteStore((state) => state.updateNote);
    const togglePinNote = useNoteStore((state) => state.togglePinNote);
    const archiveNote = useNoteStore((state) => state.archiveNote);
    const unarchiveNote = useNoteStore((state) => state.unarchiveNote);
    const deleteNote = useNoteStore((state) => state.deleteNote);
    const listItems = useNoteStore((state) => state.listItems[id]) ?? [];
    const addListItem = useNoteStore((state) => state.addListItem);
    const addListItems = useNoteStore((state) => state.addListItems);
    const deleteAllListItems = useNoteStore((state) => state.deleteAllListItems);
    const toggleListItem = useNoteStore((state) => state.toggleListItem);
    const updateListItemTitle = useNoteStore((state) => state.updateListItemTitle);
    const deleteListItem = useNoteStore((state) => state.deleteListItem);
    const reorderListItems = useNoteStore((state) => state.reorderListItems);
    const fetchListItems = useNoteStore((state) => state.fetchListItems);
    const projects = useProjectStore((state) => state.projects);

    const [title, setTitle] = useState(note?.title ?? '');
    const [body, setBody] = useState(note?.body ?? '');
    const [noteType, setNoteType] = useState<'text' | 'list'>(note?.noteType ?? 'text');
    const [pinned, setPinned] = useState(note?.pinned ?? false);
    const [archived, setArchived] = useState(note?.archived ?? false);
    const [projectID, setProjectID] = useState<string | ''>(note?.projectID ?? '');
    const [listItemInput, setListItemInput] = useState('');
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [shareDialogOpen, setShareDialogOpen] = useState(false);
    const [projectDialogOpen, setProjectDialogOpen] = useState(false);
    const [menuOpen, setMenuOpen] = useState(false);
    const [deleteCompletedDialogOpen, setDeleteCompletedDialogOpen] = useState(false);
    const [deletingCompleted, setDeletingCompleted] = useState(false);
    const [completedCollapsed, setCompletedCollapsed] = useState(false);
    const [statusMessage, setStatusMessage] = useState('');
    // Editor/viewer toggle for markdown text notes.
    const [bodyMode, setBodyMode] = useState<'edit' | 'preview'>('edit');

    const titleRef = useRef(title);
    const bodyRef = useRef(body);
    const projectIDRef = useRef(projectID);
    const handlingBackRef = useRef(false);
    // Last values known to match the store (as loaded or as last saved). Dirty = local differs from this.
    const snapshotRef = useRef({ title: note?.title ?? '', body: note?.body ?? '', projectID: note?.projectID ?? '' });
    // Project the note had when this screen opened it (e.g. created from a project
    // page). Only a project the user picks here counts as content on Back.
    const openedProjectIDRef = useRef<string | null>(note ? note.projectID ?? '' : null);
    const pendingTitlesRef = useRef(new Map<string, string>());
    const convertingRef = useRef(false);
    const addingItemRef = useRef(false);
    const shareOpenedRef = useRef(false);
    titleRef.current = title;
    bodyRef.current = body;
    projectIDRef.current = projectID;
    useLayoutEffect(() => {
        navigation.setOptions({
            headerRight: () => (
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="More note options"
                    hitSlop={10}
                    onPress={() => setMenuOpen(true)}
                    className="rounded-xl p-2 active:opacity-70"
                >
                    <MaterialCommunityIcons name="dots-vertical" size={24} color={theme.onSurface} />
                </Pressable>
            ),
        });

        return () => navigation.setOptions({ headerRight: undefined });
    }, [navigation, theme.onSurface]);

    // Follow the store: fields the user has not edited take the stored value (e.g. an edit
    // from another device); edited fields keep the local text until it is saved.
    useEffect(() => {
        if (!note) return;
        if (openedProjectIDRef.current === null) openedProjectIDRef.current = note.projectID ?? '';
        const snap = snapshotRef.current;
        if (titleRef.current === snap.title) {
            snap.title = note.title;
            if (titleRef.current !== note.title) setTitle(note.title);
        }
        if (bodyRef.current === snap.body) {
            snap.body = note.body;
            if (bodyRef.current !== note.body) setBody(note.body);
        }
        const storedProject = note.projectID ?? '';
        if (projectIDRef.current === snap.projectID) {
            snap.projectID = storedProject;
            if (projectIDRef.current !== storedProject) setProjectID(storedProject);
        }
        setNoteType(note.noteType);
        setPinned(note.pinned);
        setArchived(note.archived);
    }, [note]);

    useEffect(() => {
        let mounted = true;
        AsyncStorage.getItem(collapseKey(id)).then((value) => {
            if (mounted) setCompletedCollapsed(value === 'true');
        });
        return () => { mounted = false; };
    }, [id]);

    useEffect(() => {
        void AsyncStorage.setItem(collapseKey(id), String(completedCollapsed));
    }, [id, completedCollapsed]);

    /** Writes only the fields that differ from the snapshot. Returns true when nothing needed saving. */
    const saveChanges = async (): Promise<boolean> => {
        if (!useNoteStore.getState().getNoteById(id)) return true;
        const snap = snapshotRef.current;
        const sent = { title: titleRef.current, body: bodyRef.current, projectID: projectIDRef.current };
        const changes: { title?: string; body?: string; projectID?: string | null } = {};
        if (sent.title !== snap.title) changes.title = sent.title;
        if (sent.body !== snap.body) changes.body = sent.body;
        if (sent.projectID !== snap.projectID) changes.projectID = sent.projectID || null;
        if (Object.keys(changes).length === 0) return true;
        const ok = await updateNote(id, changes);
        if (ok) {
            if ('title' in changes) snap.title = sent.title;
            if ('body' in changes) snap.body = sent.body;
            if ('projectID' in changes) snap.projectID = sent.projectID;
        }
        return ok;
    };
    const saveChangesRef = useRef(saveChanges);
    saveChangesRef.current = saveChanges;

    useEffect(() => {
        const timer = setTimeout(() => { void saveChangesRef.current(); }, 1000);
        return () => clearTimeout(timer);
    }, [title, body, projectID]);

    /** Writes pending checklist title edits. Returns false when any write failed. */
    const flushChecklistTitles = async (): Promise<boolean> => {
        const results = await Promise.all([...pendingTitlesRef.current.entries()].map(([itemID, text]) => commitItemTitle(itemID, text, true)));
        return results.every(Boolean);
    };

    const commitItemTitle = async (itemID: string, text: string, final: boolean): Promise<boolean> => {
        if (!pendingTitlesRef.current.has(itemID)) return true;
        const trimmed = text.trim();
        if (!trimmed) {
            // Blank items are not allowed: keep waiting while typing, remove the item once editing ends.
            if (!final) return true;
            pendingTitlesRef.current.delete(itemID);
            const removed = await deleteListItem(itemID);
            if (!removed) setStatusMessage(useNoteStore.getState().error ?? 'Unable to remove blank item.');
            return removed;
        }
        pendingTitlesRef.current.delete(itemID);
        const item = useNoteStore.getState().listItems[id]?.find((entry) => entry.recordID === itemID);
        if (!item || item.title === trimmed) return true;
        const ok = await updateListItemTitle(itemID, trimmed);
        if (!ok) setStatusMessage(useNoteStore.getState().error ?? 'Unable to save checklist item.');
        return ok;
    };
    const commitItemTitleRef = useRef(commitItemTitle);
    commitItemTitleRef.current = commitItemTitle;
    const stableCommitItemTitle = useRef((itemID: string, text: string, final: boolean) => { void commitItemTitleRef.current(itemID, text, final); }).current;
    const stableDraftItemTitle = useRef((itemID: string, text: string) => { pendingTitlesRef.current.set(itemID, text); }).current;

    /** Saves or deletes on Back. Returns an error message, or null when Back may proceed. */
    const finishNote = async (): Promise<string | null> => {
        if (!(await flushChecklistTitles())) return useNoteStore.getState().error ?? 'Unable to save checklist.';
        const state = useNoteStore.getState();
        const fresh = state.getNoteById(id);
        if (!fresh) return null;
        const snap = snapshotRef.current;
        const openedProjectID = openedProjectIDRef.current ?? fresh.projectID ?? '';
        // Delete only when the note is blank in every respect, judged on the store as it is now.
        const canDelete = titleRef.current.trim() === '' && bodyRef.current.trim() === ''
            && fresh.title.trim() === '' && fresh.body.trim() === ''
            && fresh.title === snap.title && fresh.body === snap.body
            && fresh.noteType === 'text'
            && (state.listItems[id]?.length ?? 0) === 0
            && fresh.creatorID === userId
            && (fresh.projectID ?? '') === openedProjectID && projectIDRef.current === openedProjectID
            && !fresh.pinned
            && !shareOpenedRef.current;
        if (canDelete) {
            return (await deleteNote(id)) ? null : (useNoteStore.getState().error ?? 'Unable to delete note.');
        }
        return (await saveChanges()) ? null : (useNoteStore.getState().error ?? 'Unable to save note.');
    };
    const finishNoteRef = useRef(finishNote);
    finishNoteRef.current = finishNote;

    const hasNote = !!note;
    useEffect(() => {
        const unsubscribe = navigation.addListener('beforeRemove', (event) => {
            if (!hasNote || handlingBackRef.current) return;

            event.preventDefault();
            const run = async () => {
                handlingBackRef.current = true;
                const failure = await finishNoteRef.current();
                if (!failure) {
                    navigation.dispatch(event.data.action);
                    return;
                }
                handlingBackRef.current = false;
                Alert.alert('Could not save note', failure, [
                    { text: 'Keep editing', style: 'cancel' },
                    { text: 'Retry', onPress: () => { void run(); } },
                    {
                        text: 'Discard changes',
                        style: 'destructive',
                        onPress: () => {
                            handlingBackRef.current = true;
                            navigation.dispatch(event.data.action);
                        },
                    },
                ]);
            };
            void run();
        });
        return unsubscribe;
    }, [navigation, hasNote]);

    useEffect(() => {
        if (id && noteType === 'list') void fetchListItems(id);
    }, [id, noteType, fetchListItems]);

    const sortedItems = useMemo(() => [...listItems].sort((a, b) => a.indexOrder - b.indexOrder), [listItems]);
    const activeItems = sortedItems.filter((item) => !item.isCompleted);
    const completedItems = sortedItems.filter((item) => item.isCompleted);
    const activeItemsRef = useRef(activeItems);
    const completedItemsRef = useRef(completedItems);
    const noteIDRef = useRef(id);
    const reorderListItemsRef = useRef(reorderListItems);
    activeItemsRef.current = activeItems;
    completedItemsRef.current = completedItems;
    noteIDRef.current = id;
    reorderListItemsRef.current = reorderListItems;
    const isCreator = note?.creatorID === userId;
    const iconColor = theme.secondary;

    const handleTogglePin = async () => {
        if (!id || !isCreator) return;
        const success = await togglePinNote(id);
        if (success) setPinned((value) => !value);
        else setStatusMessage(useNoteStore.getState().error ?? 'Unable to update pin status.');
    };

    const handleArchive = async () => {
        if (!id || !isCreator) return;
        const success = archived ? await unarchiveNote(id) : await archiveNote(id);
        if (success) setArchived((value) => !value);
        else setStatusMessage(useNoteStore.getState().error ?? 'Unable to update archive status.');
    };

    const handleToggleNoteType = async () => {
        if (!id || convertingRef.current) return;
        convertingRef.current = true;
        const fail = () => setStatusMessage(useNoteStore.getState().error ?? 'Unable to change note type.');
        try {
            if (noteType === 'text') {
                const entries = textToChecklistEntries(bodyRef.current);
                if (!entries) {
                    setStatusMessage('Too long to convert: a checklist holds at most 100 items. Shorten the note first.');
                    return;
                }
                // Items left over from an earlier failed conversion: the text is the source of truth now.
                if ((useNoteStore.getState().listItems[id]?.length ?? 0) > 0 && !(await deleteAllListItems(id))) return fail();
                if (entries.length > 0 && !(await addListItems(id, entries))) return fail();
                if (!(await updateNote(id, { noteType: 'list', body: '' }))) {
                    await deleteAllListItems(id);
                    return fail();
                }
                snapshotRef.current.body = '';
                setBody('');
                setNoteType('list');
            } else {
                if (!(await flushChecklistTitles())) return fail();
                const items = useNoteStore.getState().listItems[id] ?? [];
                const text = checklistToText(items);
                if (!(await updateNote(id, { noteType: 'text', body: text }))) return fail();
                snapshotRef.current.body = text;
                setBody(text);
                setNoteType('text');
                if (items.length > 0 && !(await deleteAllListItems(id))) {
                    setStatusMessage('Converted to text, but some checklist items could not be removed. Their text is kept in the note.');
                }
            }
        } finally {
            convertingRef.current = false;
        }
    };

    const handleAddListItem = async () => {
        if (!listItemInput.trim() || !id || addingItemRef.current) return;
        addingItemRef.current = true;
        try {
            const result = await addListItem(id, listItemInput.trim());
            if (result) setListItemInput('');
            else setStatusMessage(useNoteStore.getState().error ?? 'Unable to add checklist item.');
        } finally {
            addingItemRef.current = false;
        }
    };

    const reorderItem = async (itemID: string, targetIndex: number) => {
        const currentActiveItems = activeItemsRef.current;
        const currentIndex = currentActiveItems.findIndex((item) => item.recordID === itemID);
        if (currentIndex < 0 || currentIndex === targetIndex) return;
        const reorderedActive = moveItem(currentActiveItems, currentIndex, targetIndex);
        const success = await reorderListItemsRef.current(noteIDRef.current, [...reorderedActive, ...completedItemsRef.current]);
        if (!success) setStatusMessage(useNoteStore.getState().error ?? 'Unable to reorder checklist.');
    };

    const drag = useChecklistDrag(activeItems.map((item) => item.recordID), (itemID, targetIndex) => { void reorderItem(itemID, targetIndex); });

    const handleDeleteAllCompleted = async () => {
        setDeleteCompletedDialogOpen(false);
        setDeletingCompleted(true);
        let failed = 0;
        for (const item of completedItems) if (!(await deleteListItem(item.recordID))) failed += 1;
        setDeletingCompleted(false);
        if (failed > 0) setStatusMessage(`Unable to delete ${failed} completed item${failed === 1 ? '' : 's'}.`);
    };

    const handleProjectChange = async (value: string | null) => {
        const next = value ?? '';
        setProjectID(next);
        setProjectDialogOpen(false);
        const success = await updateNote(id, { projectID: next || null });
        if (success) {
            snapshotRef.current.projectID = next;
        } else {
            setProjectID(snapshotRef.current.projectID);
            setStatusMessage(useNoteStore.getState().error ?? 'Unable to update project.');
        }
    };

    const handleDeleteNote = async () => {
        setDeleteDialogOpen(false);
        if (!id) return;
        handlingBackRef.current = true;
        pendingTitlesRef.current.clear();
        const success = await deleteNote(id);
        if (success) navigation.goBack();
        else {
            handlingBackRef.current = false;
            setStatusMessage(useNoteStore.getState().error ?? 'Unable to delete note.');
        }
    };

    const isNoteBlank = () => title.trim().length === 0 && body.trim().length === 0 && listItems.length === 0;

    return (
        <View className="flex-1" style={{ backgroundColor: theme.background }}>
            <ScrollView
                className="flex-1"
                scrollEnabled={!drag.dragging}
                contentContainerStyle={{ padding: 16, paddingBottom: windowHeight * 0.7 + tabBarHeight + 10, gap: 12 }}
                keyboardShouldPersistTaps="handled"
            >
                <View className="gap-3">
                    <Pressable onPress={() => setProjectDialogOpen(true)} accessibilityRole="button" accessibilityLabel="Project" accessibilityHint="Choose a project for this note">
                        <TextField
                            placeholder="Project"
                            value={projects.find((project) => project.recordID === projectID)?.name ?? ''}
                            editable={false}
                            trailing={<MaterialCommunityIcons name="chevron-down" size={20} color={theme.onSurfaceVariant} />}
                        />
                    </Pressable>
                    <TextField placeholder="Untitled" value={title} onChangeText={setTitle} maxLength={MAX_TITLE_LENGTH} accessibilityLabel="Note title" borderless inputClassName="text-2xl font-semibold" />
                </View>

                {noteType === 'text'
                    ?
                    <View className="gap-2">
                        <View className="px-1"><MarkdownModeToggle mode={bodyMode} onChange={setBodyMode} tokens={theme} /></View>
                        {bodyMode === 'edit'
                            ?
                            <View className="-mx-4">
                                <TextField placeholder="Write something in Markdown…" value={body} onChangeText={setBody} multiline borderless inputClassName="min-h-56 mx-3" />
                            </View>
                            :
                            <View className="min-h-56 px-1">
                                <MarkdownPreview content={body} emptyText="Nothing to preview yet. Switch to Edit to start writing." />
                            </View>}
                    </View>
                    :
                    <View className="-mx-4">
                        <View className="mb-3 flex-row items-center justify-between px-4">
                            <View>
                                <Text variant="title">Checklist</Text>
                                <Text variant="bodySmall">{completedItems.length} of {sortedItems.length} complete</Text>
                            </View>{completedItems.length > 0
                                ?
                                <Button variant="text" compact onPress={() => setCompletedCollapsed((value) => !value)}>
                                    {completedCollapsed ? 'Show completed' : 'Hide completed'}</Button> : null}
                        </View>
                        {activeItems.length === 0 && completedItems.length === 0 ? <Text variant="bodySmall" className="px-4 py-2">Add your first item below.</Text> : null}{activeItems.map((item, index) => <Animated.View key={item.recordID} onLayout={(event) => drag.onRowLayout(item.recordID, event.nativeEvent.layout)} style={[{ backgroundColor: theme.background }, drag.rowStyle(item.recordID, index)]}><View className="flex-row items-center border-t border-outline-variant py-1 dark:border-outline-variant-dark"><Checkbox status="unchecked" onPress={() => toggleListItem(item.recordID)} accessibilityLabel={`Toggle ${item.title || 'checklist item'}`} /><ChecklistTitleField itemID={item.recordID} title={item.title} label={`Checklist item ${index + 1}`} onDraft={stableDraftItemTitle} onCommit={stableCommitItemTitle} className="min-w-0 flex-1" /><ChecklistDragHandle label={`Drag to reorder ${item.title}`} color={theme.onSurfaceVariant} {...drag.handleCallbacks(item.recordID)} /><Button variant="text" compact icon={<MaterialCommunityIcons name="delete-outline" size={19} color={theme.onSurfaceVariant} />} accessibilityLabel="Delete checklist item" onPress={() => deleteListItem(item.recordID)} /></View></Animated.View>)}{!completedCollapsed && completedItems.length > 0 ? <View className="mt-2 border-t border-outline-variant pt-1 dark:border-outline-variant-dark">{completedItems.map((item) => <View key={item.recordID} className="flex-row items-center"><Checkbox status="checked" onPress={() => toggleListItem(item.recordID)} accessibilityLabel={`Toggle ${item.title || 'checklist item'}`} /><ChecklistTitleField itemID={item.recordID} title={item.title} label="Completed checklist item" onDraft={stableDraftItemTitle} onCommit={stableCommitItemTitle} inputClassName="line-through text-on-surface-variant" className="min-w-0 flex-1" /><Button variant="text" compact icon={<MaterialCommunityIcons name="delete-outline" size={19} color={theme.onSurfaceVariant} />} accessibilityLabel="Delete completed checklist item" onPress={() => deleteListItem(item.recordID)} /></View>)}<Button variant="danger" compact className="mt-2 self-start" onPress={() => setDeleteCompletedDialogOpen(true)}>Delete all completed</Button></View> : null}<View className="mt-3 flex-row items-center gap-2 px-4"><TextField placeholder="Add an item" value={listItemInput} onChangeText={setListItemInput} onSubmitEditing={handleAddListItem} maxLength={255} accessibilityLabel="New checklist item" className="min-w-0 flex-1" /><Button compact onPress={handleAddListItem} disabled={!listItemInput.trim()}>Add</Button></View>
                    </View>}

            </ScrollView>

            <Dialog visible={menuOpen} onDismiss={() => setMenuOpen(false)} title="More options" actions={<Button variant="text" compact onPress={() => setMenuOpen(false)}>Close</Button>}><View className="gap-2"><Text variant="label">Note type</Text><Button variant={noteType === 'text' ? 'tonal' : 'outlined'} compact className="justify-start" disabled={archived || noteType === 'text'} icon={<MaterialCommunityIcons name="note-text-outline" size={18} color={theme.onSurfaceVariant} />} onPress={() => { setMenuOpen(false); void handleToggleNoteType(); }}>Text note</Button><Button variant={noteType === 'list' ? 'tonal' : 'outlined'} compact className="justify-start" disabled={archived || noteType === 'list'} icon={<MaterialCommunityIcons name="format-list-checks" size={18} color={theme.onSurfaceVariant} />} onPress={() => { setMenuOpen(false); void handleToggleNoteType(); }}>Checklist</Button>{isCreator ? <><Text variant="label" className="mt-2">Actions</Text><Button variant="outlined" compact className="justify-start" icon={<MaterialCommunityIcons name={pinned ? 'pin' : 'pin-outline'} size={18} color={iconColor} />} onPress={() => { setMenuOpen(false); void handleTogglePin(); }}>{pinned ? 'Unpin' : 'Pin'}</Button><Button variant="outlined" compact className="justify-start" icon={<MaterialCommunityIcons name={archived ? 'archive' : 'archive-outline'} size={18} color={iconColor} />} onPress={() => { setMenuOpen(false); void handleArchive(); }}>{archived ? 'Unarchive' : 'Archive'}</Button><Button variant="outlined" compact className="justify-start" icon={<MaterialCommunityIcons name="share-variant-outline" size={18} color={iconColor} />} onPress={() => { setMenuOpen(false); shareOpenedRef.current = true; setShareDialogOpen(true); }}>Share</Button><Button variant="danger" compact className="justify-start" icon={<MaterialCommunityIcons name="delete-outline" size={18} color={theme.error} />} onPress={() => { setMenuOpen(false); setDeleteDialogOpen(true); }}>Delete</Button></> : <Text variant="bodySmall" className="mt-2">Shared with you. Only the owner can pin, archive, share or delete this note.</Text>}</View></Dialog>
            <Dialog visible={projectDialogOpen} onDismiss={() => setProjectDialogOpen(false)} title="Assign project" actions={<Button variant="text" compact onPress={() => setProjectDialogOpen(false)}>Done</Button>}><ScrollView className="max-h-80"><Button variant={projectID === '' ? 'tonal' : 'outlined'} compact className="mb-2 justify-start" onPress={() => handleProjectChange(null)}>No project</Button>{projects.map((project) => <Button key={project.recordID} variant={project.recordID === projectID ? 'tonal' : 'outlined'} compact className="mb-2 justify-start" onPress={() => handleProjectChange(project.recordID)}>{project.name || '(untitled project)'}</Button>)}</ScrollView></Dialog>
            <Dialog visible={deleteDialogOpen} onDismiss={() => setDeleteDialogOpen(false)} title="Delete note" actions={<><Button variant="text" compact onPress={() => setDeleteDialogOpen(false)}>Cancel</Button><Button variant="danger" compact onPress={handleDeleteNote}>Delete</Button></>}><Text>{isNoteBlank() ? 'This note is empty. Are you sure you want to delete it?' : 'Are you sure you want to delete this note?'}</Text></Dialog>
            <Dialog visible={deleteCompletedDialogOpen} onDismiss={() => setDeleteCompletedDialogOpen(false)} title="Delete completed items" actions={<><Button variant="text" compact onPress={() => setDeleteCompletedDialogOpen(false)}>Cancel</Button><Button variant="danger" compact loading={deletingCompleted} onPress={handleDeleteAllCompleted}>Delete all</Button></>}><Text>Delete {completedItems.length} completed checklist item{completedItems.length === 1 ? '' : 's'}? This cannot be undone.</Text></Dialog>
            {id && isCreator ? <ShareNoteDialog visible={shareDialogOpen} noteId={id} onClose={() => setShareDialogOpen(false)} /> : null}
            <Snackbar visible={!!statusMessage} onDismiss={() => setStatusMessage('')} onAction={() => setStatusMessage('')} bottomOffset={tabBarHeight + 24}>{statusMessage}</Snackbar>
        </View>
    );
}
