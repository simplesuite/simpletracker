import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Button, Dialog, Text, TextField, getUiTheme } from '@simpletracker/ui';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import {
    getRecentlySharedWithUsers,
    lookupUserByID,
    searchUsers,
    useNoteStore,
    useOfflineStore,
} from '@simpletracker/core';
import type { NoteShared } from '@simpletracker/core';
import { useAuthStore } from '../store/authStore';
import { useThemeStore } from '../store/themeStore';

type ShareUser = { recordID: string; fullName: string; email: string };
type NoteShare = NoteShared & ShareUser;

interface ShareNoteDialogProps {
    visible: boolean;
    noteId: string;
    onClose: () => void;
}

export function ShareNoteDialog({ visible, noteId, onClose }: ShareNoteDialogProps) {
    const { effectiveTheme } = useThemeStore();
    const theme = getUiTheme(effectiveTheme);
    const userId = useAuthStore((s) => s.userId);
    const shareNote = useNoteStore((s) => s.shareNote);
    const unshareNote = useNoteStore((s) => s.unshareNote);
    const loadSharesForNote = useNoteStore((s) => s.loadSharesForNote);
    const isOnline = useOfflineStore((s) => s.isOnline);
    const [query, setQuery] = useState('');
    const [results, setResults] = useState<ShareUser[]>([]);
    const [recentUsers, setRecentUsers] = useState<ShareUser[]>([]);
    const [selectedUser, setSelectedUser] = useState<ShareUser | null>(null);
    const [shares, setShares] = useState<NoteShare[]>([]);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [searchLoading, setSearchLoading] = useState(false);
    const [sharesLoading, setSharesLoading] = useState(false);
    const [sharesFailed, setSharesFailed] = useState(false);
    const searchRequestRef = useRef(0);
    const sharesRequestRef = useRef(0);

    const loadShares = async () => {
        if (!noteId) return;
        const requestID = ++sharesRequestRef.current;
        setSharesLoading(true);
        setSharesFailed(false);
        try {
            const records = await loadSharesForNote(noteId);
            if (requestID !== sharesRequestRef.current) return;
            if (records === null) {
                setSharesFailed(true);
                return;
            }
            const enriched = await Promise.all(records.map(async (share) => {
                const user = await lookupUserByID(share.sharedToID);
                return {
                    ...share,
                    recordID: share.recordID,
                    fullName: user?.fullName || share.sharedToID,
                    email: user?.email || '',
                };
            }));
            if (requestID === sharesRequestRef.current) setShares(enriched);
        } catch {
            if (requestID === sharesRequestRef.current) setSharesFailed(true);
        } finally {
            if (requestID === sharesRequestRef.current) setSharesLoading(false);
        }
    };

    useEffect(() => {
        if (!visible || !userId) return;
        setError('');
        searchRequestRef.current += 1;
        setShares([]);
        setSelectedUser(null);
        setQuery('');
        setResults([]);
        loadShares();
        getRecentlySharedWithUsers(userId).then(setRecentUsers).catch(() => setRecentUsers([]));
    }, [visible, noteId, userId]);

    const handleQueryChange = async (value: string) => {
        const requestID = ++searchRequestRef.current;
        setQuery(value);
        setSelectedUser(null);
        setError('');
        if (value.trim().length < 2 || !userId) {
            setResults([]);
            return;
        }
        setSearchLoading(true);
        try {
            const found = await searchUsers(value, userId, { throwOnError: true });
            if (requestID !== searchRequestRef.current) return;
            const sharedIDs = new Set(shares.map((share) => share.sharedToID));
            setResults(found.filter((user) => !sharedIDs.has(user.recordID)));
        } catch {
            if (requestID === searchRequestRef.current) setError('Unable to search users right now.');
        } finally {
            if (requestID === searchRequestRef.current) setSearchLoading(false);
        }
    };

    const handleShare = async () => {
        if (!noteId || !selectedUser) {
            setError('Select a user to share with.');
            return;
        }
        if (!isOnline) {
            setError('You are offline. Sharing needs an internet connection.');
            return;
        }
        setLoading(true);
        setError('');
        try {
            const success = await shareNote(noteId, selectedUser.recordID);
            if (success) {
                setSelectedUser(null);
                setQuery('');
                setResults([]);
                await loadShares();
            } else {
                setError(useNoteStore.getState().error ?? 'Failed to share note.');
            }
        } catch {
            setError('Failed to share note. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    const handleUnshare = async (sharedToID: string) => {
        setError('');
        if (!isOnline) {
            setError('You are offline. Removing a share needs an internet connection.');
            return;
        }
        try {
            const success = await unshareNote(noteId, sharedToID);
            if (success) setShares((current) => current.filter((share) => share.sharedToID !== sharedToID));
            else setError(useNoteStore.getState().error ?? 'Failed to remove share.');
        } catch {
            setError('Failed to remove share. Please try again.');
        }
    };

    const sharedIDs = new Set(shares.map((share) => share.sharedToID));
    const visibleRecentUsers = recentUsers.filter((user) => !sharedIDs.has(user.recordID));

    return (
        <Dialog
            visible={visible}
            onDismiss={onClose}
            title="Share Note"
            actions={(
                <>
                    <Button variant="text" compact onPress={onClose}>Done</Button>
                    <Button compact onPress={handleShare} loading={loading} disabled={!selectedUser || !isOnline}>Share</Button>
                </>
            )}
        >
            <ScrollView className="max-h-96" keyboardShouldPersistTaps="handled">
                {!isOnline ? <Text variant="bodySmall" className="mb-3" style={{ color: theme.error }}>You are offline. Sharing and share changes need an internet connection; the list below may be out of date.</Text> : null}
                <TextField
                    label="Find a user"
                    placeholder="Search by name or email"
                    value={query}
                    onChangeText={handleQueryChange}
                    autoCapitalize="none"
                    leading={<MaterialCommunityIcons name="magnify" size={19} color={theme.onSurfaceVariant} />}
                    error={!!error}
                />
                {searchLoading ? <Text variant="bodySmall" className="py-3">Searching…</Text> : null}
                {selectedUser ? (
                    <View className="mt-3 rounded-2xl bg-secondary-container dark:bg-secondary-container-dark">
                        <Text variant="bodySmall">Share this note with</Text>
                        <Text className="font-semibold">{selectedUser.fullName || selectedUser.email}</Text>
                        <Text variant="bodySmall">{selectedUser.email}</Text>
                        <Button variant="text" compact className="mt-1 self-start" onPress={() => setSelectedUser(null)}>Choose another</Button>
                    </View>
                ) : null}
                {!selectedUser && results.length > 0 ? (
                    <View className="mt-3 gap-2">
                        <Text variant="label">Search results</Text>
                        {results.map((user) => (
                            <Button key={user.recordID} variant="outlined" compact className="justify-start" onPress={() => setSelectedUser(user)}>
                                {user.fullName || user.email}
                            </Button>
                        ))}
                    </View>
                ) : null}
                {!selectedUser && !query.trim() && visibleRecentUsers.length > 0 ? (
                    <View className="mt-3 gap-2">
                        <Text variant="label">Recently shared with</Text>
                        {visibleRecentUsers.map((user) => (
                            <Button key={user.recordID} variant="outlined" compact className="justify-start" onPress={() => setSelectedUser(user)}>
                                {user.fullName || user.email}
                            </Button>
                        ))}
                    </View>
                ) : null}
                <View className="mt-4 border-t border-outline-variant pt-3 dark:border-outline-variant-dark">
                    <Text variant="label">Currently shared with</Text>
                    {sharesLoading ? <Text variant="bodySmall" className="py-3">Loading shares…</Text> : sharesFailed ? (
                        <View className="py-3">
                            <Text variant="bodySmall" style={{ color: theme.error }}>{isOnline ? 'Unable to load who this note is shared with. It may be shared.' : 'You are offline, so who this note is shared with cannot be loaded. It may be shared.'}</Text>
                            <Button variant="text" compact className="mt-1 self-start" onPress={() => { void loadShares(); }}>Retry</Button>
                        </View>
                    ) : shares.length === 0 ? <Text variant="bodySmall" className="py-3">Not shared with anyone.</Text> : shares.map((share) => (
                        <View key={share.recordID} className="flex-row items-center border-b border-outline-variant py-2 dark:border-outline-variant-dark">
                            <View className="min-w-0 flex-1">
                                <Text numberOfLines={1} className="font-semibold">{share.fullName}</Text>
                                {share.email ? <Text variant="bodySmall" numberOfLines={1}>{share.email}</Text> : null}
                            </View>
                            <Button variant="danger" compact icon={<MaterialCommunityIcons name="account-remove-outline" size={17} color={theme.error} />} accessibilityLabel={`Remove ${share.fullName}`} onPress={() => handleUnshare(share.sharedToID)}>Remove</Button>
                        </View>
                    ))}
                </View>
                {error ? <Text variant="bodySmall" className="mt-3" style={{ color: theme.error }}>{error}</Text> : null}
            </ScrollView>
        </Dialog>
    );
}
