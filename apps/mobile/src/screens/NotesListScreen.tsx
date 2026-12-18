import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, SectionList, Text as NativeText, TextInput, View } from 'react-native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { openDetail } from '../navigation/openDetail';
import { useColorScheme } from 'nativewind';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { refreshAllData, useNoteStore, useProjectStore } from '@simpletracker/core';
import type { NotesStackParamList } from '../navigation/types';
import { useAuthStore } from '../store/authStore';
import { useThemeStore } from '../store/themeStore';
import { Pill, Surface, getUiTheme } from '@simpletracker/ui';

type Nav = NativeStackNavigationProp<NotesStackParamList, 'NotesList'>;

type NoteSection = {
    title: string;
    data: ReturnType<typeof useNoteStore.getState>['notes'];
};

function formatUpdatedAt(updatedAt: number) {
    return new Date(updatedAt).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
    });
}

type NoteItem = ReturnType<typeof useNoteStore.getState>['notes'][number];

function NoteCard({ item, projectName, isOwn, navigation, theme }: {
    item: NoteItem;
    projectName: string | undefined;
    isOwn: boolean;
    navigation: Nav;
    theme: ReturnType<typeof getUiTheme>;
}) {
    const isChecklist = item.noteType === 'list';
    // A string selector: the card re-renders only when its own preview text changes.
    const checklistPreview = useNoteStore((s) => (s.listItems[item.recordID] ?? []).slice(0, 2).map((entry) => `${entry.isCompleted ? '☑' : '☐'} ${entry.title || '(untitled)'}`).join(' · '));
    const description = isChecklist ? checklistPreview || 'Checklist' : item.body.trim() || 'No content yet';
    const cardLabel = [item.title || 'Untitled note', isChecklist ? 'checklist' : 'note', item.pinned ? 'pinned' : '', isOwn ? '' : 'shared with you', projectName ? `project ${projectName}` : '', description].filter(Boolean).join(', ');

    return (
        <Surface className={`mx-4 mb-3 overflow-hidden ${item.archived ? 'opacity-60' : ''}`}>
            <Pressable onPress={() => openDetail(navigation, 'NoteDetail', item.recordID)} accessibilityRole="button" accessibilityLabel={cardLabel} className="active:opacity-70">
                <View className="flex-row items-center px-4 py-3">
                    <View className={`h-11 w-11 items-center justify-center rounded-2xl ${isChecklist ? 'bg-secondary-container dark:bg-secondary-container-dark' : 'bg-primary-container dark:bg-primary-container-dark'}`}>
                        <MaterialCommunityIcons
                            name={isChecklist ? 'format-list-checks' : 'note-text-outline'}
                            size={22}
                            color={isChecklist ? theme.secondary : theme.primary}
                        />
                    </View>
                    <View className="min-w-0 flex-1 pl-3">
                        <View className="flex-row items-center">
                            <NativeText numberOfLines={1} className="min-w-0 flex-1 text-base font-semibold text-on-surface dark:text-on-surface-dark">
                                {item.title || '(untitled)'}
                            </NativeText>
                            {item.pinned && <MaterialCommunityIcons name="pin" size={15} color={theme.primary} accessibilityLabel="Pinned" />}
                            {!isOwn && <MaterialCommunityIcons name="account-multiple-outline" size={15} color={theme.secondary} accessibilityLabel="Shared with you" />}
                        </View>
                        <NativeText numberOfLines={1} className="mt-1 text-sm text-on-surface-variant dark:text-on-surface-variant-dark">
                            {description}
                        </NativeText>
                        <View className="mt-2 flex-row items-center justify-between gap-2">
                            <NativeText className="min-w-0 flex-1 text-xs text-on-surface-variant dark:text-on-surface-variant-dark">
                                Updated {formatUpdatedAt(item.updatedAt)}
                            </NativeText>
                            {projectName && (
                                <View className="min-w-0 flex-shrink rounded-full border border-outline-variant px-2 py-0.5 dark:border-outline-variant-dark">
                                    <NativeText numberOfLines={1} className="text-xs font-medium text-on-surface-variant dark:text-on-surface-variant-dark">
                                        {projectName}
                                    </NativeText>
                                </View>
                            )}
                        </View>
                    </View>
                </View>
            </Pressable>
        </Surface>
    );
}

export function NotesListScreen() {
    const tabBarHeight = useBottomTabBarHeight();
    const navigation = useNavigation<Nav>();
    const notes = useNoteStore((s) => s.notes);
    const sharedNotes = useNoteStore((s) => s.sharedNotes);
    const archivedNotes = useNoteStore((s) => s.archivedNotes);
    const userId = useAuthStore((s) => s.userId);
    const createNote = useNoteStore((s) => s.createNote);
    const projects = useProjectStore((s) => s.projects);
    const { effectiveTheme } = useThemeStore();
    const theme = getUiTheme(effectiveTheme);
    const { setColorScheme } = useColorScheme();

    const [searchQuery, setSearchQuery] = useState('');
    const [selectedProjectIDs, setSelectedProjectIDs] = useState<Set<string>>(new Set());
    const [refreshing, setRefreshing] = useState(false);

    useEffect(() => {
        setColorScheme(effectiveTheme);
    }, [effectiveTheme, setColorScheme]);

    const onRefresh = async () => {
        setRefreshing(true);
        try {
            await refreshAllData();
        } catch (error) {
            console.warn('Failed to refresh notes:', error);
        } finally {
            setRefreshing(false);
        }
    };

    const projectNames = useMemo(() => new Map(projects.map((project) => [project.recordID, project.name])), [projects]);
    const query = searchQuery.trim().toLowerCase();
    // IDs of checklist notes whose item text matches the search, as a string so the screen
    // re-renders only when that set changes, not on every checklist edit.
    const checklistMatchKey = useNoteStore((s) => {
        if (!query) return '';
        const ids: string[] = [];
        for (const [noteID, entries] of Object.entries(s.listItems)) {
            if (entries.some((entry) => entry.title.toLowerCase().includes(query))) ids.push(noteID);
        }
        return ids.sort().join('|');
    });
    const checklistMatches = useMemo(() => new Set(checklistMatchKey ? checklistMatchKey.split('|') : []), [checklistMatchKey]);

    const addingRef = useRef(false);
    const onAdd = async () => {
        if (addingRef.current) return;
        addingRef.current = true;
        try {
            const note = await createNote();
            if (note) openDetail(navigation, 'NoteDetail', note.recordID);
        } finally {
            addingRef.current = false;
        }
    };

    const activeNotes = useMemo(
        () => Array.from(new Map([...notes, ...sharedNotes].map((note) => [note.recordID, note])).values())
            .sort((a, b) => (a.pinned === b.pinned ? b.updatedAt - a.updatedAt : a.pinned ? -1 : 1)),
        [notes, sharedNotes],
    );

    const matchesFilters = (note: (typeof activeNotes)[number]) => {
        const matchesSearch = !query || note.title.toLowerCase().includes(query) || note.body.toLowerCase().includes(query)
            || checklistMatches.has(note.recordID);
        const matchesProject = selectedProjectIDs.size === 0 || (
            typeof note.projectID === 'string' && selectedProjectIDs.has(note.projectID)
        );
        return matchesSearch && matchesProject;
    };

    const filteredNotes = activeNotes.filter(matchesFilters);
    const filteredArchivedNotes = archivedNotes.filter(matchesFilters);

    const projectCounts = useMemo(() => {
        const counts = new Map<string, number>();
        for (const note of activeNotes) if (note.projectID) counts.set(note.projectID, (counts.get(note.projectID) ?? 0) + 1);
        return counts;
    }, [activeNotes]);
    const sortedProjects = useMemo(
        () => [...projects].sort((a, b) => (projectCounts.get(b.recordID) ?? 0) - (projectCounts.get(a.recordID) ?? 0)),
        [projects, projectCounts],
    );

    const sections: NoteSection[] = [
        ...(filteredNotes.length > 0 ? [{ title: 'Recent', data: filteredNotes }] : []),
        ...(filteredArchivedNotes.length > 0
            ? [{ title: `Archived · ${filteredArchivedNotes.length}`, data: filteredArchivedNotes }]
            : []),
    ];

    const hasFilters = searchQuery.trim().length > 0 || selectedProjectIDs.size > 0;
    const placeholderColor = theme.onSurfaceVariant;

    const toggleProjectFilter = (projectID: string) => {
        setSelectedProjectIDs((previous) => {
            const next = new Set(previous);
            if (next.has(projectID)) next.delete(projectID);
            else next.add(projectID);
            return next;
        });
    };

    return (
        <View className="flex-1 bg-background dark:bg-background-dark">
            <SectionList
                style={{ flex: 1 }}
                keyboardShouldPersistTaps="handled"
                sections={sections}
                keyExtractor={(item) => item.recordID}
                ListHeaderComponent={(
                    <>
                        <View className="px-4 pb-4 pt-4">
                            <View className="relative">
                                <MaterialCommunityIcons name="magnify" size={21} color={placeholderColor} style={{ position: 'absolute', left: 16, top: 16, zIndex: 1 }} />
                                <TextInput
                                    placeholder="Search your notes"
                                    placeholderTextColor={placeholderColor}
                                    value={searchQuery}
                                    onChangeText={setSearchQuery}
                                    autoCapitalize="none"
                                    className="h-14 rounded-2xl border border-outline-variant bg-surface pl-12 pr-12 text-base text-on-surface dark:border-outline-variant-dark dark:bg-surface-dark dark:text-on-surface-dark"
                                />
                                {searchQuery.length > 0 && (
                                    <Pressable
                                        accessibilityLabel="Clear note search"
                                        onPress={() => setSearchQuery('')}
                                        className="absolute right-3 top-3 h-9 w-9 items-center justify-center rounded-full active:bg-surface-variant dark:active:bg-surface-variant-dark"
                                    >
                                        <MaterialCommunityIcons name="close" size={18} color={placeholderColor} />
                                    </Pressable>
                                )}
                            </View>
                        </View>
                        {sortedProjects.length > 0 && (
                            <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingBottom: 11 }}>
                                <Pill selected={selectedProjectIDs.size === 0} onPress={() => setSelectedProjectIDs(new Set())}>
                                    All notes
                                </Pill>
                                {sortedProjects.map((project) => (
                                    <Pill
                                        key={project.recordID}
                                        selected={selectedProjectIDs.has(project.recordID)}
                                        onPress={() => toggleProjectFilter(project.recordID)}
                                    >
                                        {project.name} ({projectCounts.get(project.recordID) ?? 0})
                                    </Pill>
                                ))}
                            </ScrollView>
                        )}
                    </>
                )}
                contentContainerStyle={{ paddingTop: 4, paddingBottom: tabBarHeight + 96, ...(sections.length === 0 ? { flexGrow: 1 } : {}) }}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
                ListEmptyComponent={
                    <View className="flex-1 items-center justify-center px-8 pt-16">
                        <View className="mb-4 h-16 w-16 items-center justify-center rounded-3xl bg-primary-container dark:bg-primary-container-dark">
                            <MaterialCommunityIcons name={hasFilters ? 'magnify' : 'note-plus-outline'} size={30} color={theme.primary} />
                        </View>
                        <NativeText className="text-center text-lg font-bold text-on-surface dark:text-on-surface-dark">
                            {hasFilters ? 'No notes found' : 'No notes yet'}
                        </NativeText>
                        <NativeText className="mt-2 text-center text-sm leading-5 text-on-surface-variant dark:text-on-surface-variant-dark">
                            {hasFilters ? 'Try a different search or clear your filters.' : 'Capture an idea, reminder, or checklist to get started.'}
                        </NativeText>
                    </View>
                }
                renderSectionHeader={({ section }) => (
                    <View className="px-5 pb-2 pt-4">
                        <NativeText className="text-xs font-bold uppercase tracking-widest text-on-surface-variant dark:text-on-surface-variant-dark">
                            {section.title}
                        </NativeText>
                    </View>
                )}
                renderItem={({ item }) => <NoteCard item={item} projectName={item.projectID ? projectNames.get(item.projectID) : undefined} isOwn={item.creatorID === userId} navigation={navigation} theme={theme} />}
            />

            <Pressable
                accessibilityLabel="New note"
                accessibilityRole="button"
                onPress={onAdd}
                className="absolute right-4 items-center justify-center rounded-2xl bg-primary px-5 py-4 shadow-lg active:bg-primary-container dark:bg-primary dark:active:bg-primary-container-dark"
                style={{ bottom: tabBarHeight + 24 }}
            >
                <View className="flex-row items-center gap-2">
                    <MaterialCommunityIcons name="plus" size={20} color={theme.onPrimary} />
                    <NativeText className="font-bold text-on-primary dark:text-on-primary-dark">New note</NativeText>
                </View>
            </Pressable>
        </View>
    );
}
