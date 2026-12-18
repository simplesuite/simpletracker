import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Platform, ScrollView, Share, Switch, View } from 'react-native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useFocusEffect } from '@react-navigation/native';
import DateTimePicker from '@expo/ui/community/datetime-picker';
import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import QRCode from 'react-native-qrcode-svg';
import { Button, Card, Dialog, Divider, Pill, Radio, Snackbar, Text, TextField, getUiTheme } from '@simpletracker/ui';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { syncBeforeSignOut, toCsv, useNoteStore, useProjectStore, useTaskStore } from '@simpletracker/core';
import type { Note, NoteListItem, Project, Subtask, Task } from '@simpletracker/core';
import { clearStoredSession, supabase } from '../lib/supabase';
import { wipeUserData } from '../lib/wipeUserData';
import { useAuthStore } from '../store/authStore';
import { useThemeStore } from '../store/themeStore';
import { useEntitlement, redirectToBillingPortal, redirectToCheckout } from '../lib/entitlement';
import { getEffectiveNotificationsEnabled, getNotificationsEnabled, getReminderPreferences, getReminderSoundEnabled, getReminderTime, setTaskNotificationsEnabled, setTaskReminderKindEnabled, setTaskReminderSoundEnabled, setTaskReminderTime, type ReminderPreferences, type ReminderTime } from '../lib/notifications';

const NOTIFICATIONS_BLOCKED_MESSAGE = 'Notifications are blocked for this app. Open system settings to allow them.';

const appUrl = 'https://tracker.simplesuite.dev';
const guidesUrl = 'https://simplesuite.dev/guides';
const bugUrl = 'https://github.com/simplesuite/simpletracker/issues';

type CsvKind = 'notes' | 'tasks' | 'projects';

function iso(value: number | null | undefined): string {
    return value ? new Date(value).toISOString() : '';
}

const checklistText = (items: Array<{ isCompleted: boolean; title: string }> | undefined) =>
    (items ?? []).map((item) => `${item.isCompleted ? '[x]' : '[ ]'} ${item.title}`).join('\n');

function noteRows(notes: Note[], archivedNotes: Note[], projects: Project[], listItems: Record<string, NoteListItem[]>) {
    return [...notes, ...archivedNotes].map((note) => ({
        title: note.title,
        body: note.body,
        checklist: checklistText(listItems[note.recordID]),
        type: note.noteType,
        project: projects.find((project) => project.recordID === note.projectID)?.name || '',
        archived: note.archived ? 'Yes' : 'No',
        pinned: note.pinned ? 'Yes' : 'No',
        createdAt: iso(note.createdAt),
        updatedAt: iso(note.updatedAt),
    }));
}

function taskRows(tasks: Task[], projects: Project[], subtasks: Record<string, Subtask[]>) {
    return tasks.map((task) => ({
        title: task.title,
        body: task.body,
        subtasks: checklistText(subtasks[task.recordID]),
        status: task.status,
        project: projects.find((project) => project.recordID === task.projectID)?.name || '',
        dueDate: iso(task.dueDate),
        isRecurring: task.isRecurring ? 'Yes' : 'No',
        recurrenceInterval: task.recurrenceInterval ?? '',
        recurrenceUnit: task.recurrenceUnit ?? '',
        completedAt: iso(task.completedAt),
        createdAt: iso(task.createdAt),
        updatedAt: iso(task.updatedAt),
    }));
}

function projectRows(projects: Project[]) {
    return projects.map((project) => ({
        name: project.name,
        description: project.description,
        createdAt: iso(project.createdAt),
        updatedAt: iso(project.updatedAt),
    }));
}

export function SettingsScreen() {
    const tabBarHeight = useBottomTabBarHeight();
    const userId = useAuthStore((state) => state.userId);
    const { themeMode, effectiveTheme, setThemeMode } = useThemeStore();
    const theme = getUiTheme(effectiveTheme);
    const notes = useNoteStore((state) => state.notes);
    const archivedNotes = useNoteStore((state) => state.archivedNotes);
    const tasks = useTaskStore((state) => state.tasks);
    const listItems = useNoteStore((state) => state.listItems);
    const subtasks = useTaskStore((state) => state.subtasks);
    const projects = useProjectStore((state) => state.projects);
    const { entitlement, subscriptionState, unknown: planUnknown, loading: entitlementLoading, error: entitlementError, refresh: refreshEntitlement } = useEntitlement();
    const [email, setEmail] = useState<string | null>(null);
    const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [passwordError, setPasswordError] = useState('');
    const [savingPassword, setSavingPassword] = useState(false);
    const [statusMessage, setStatusMessage] = useState('');
    const [qrDialogOpen, setQrDialogOpen] = useState(false);
    const [notificationsEnabled, setNotificationsEnabled] = useState(false);
    const [notificationsLoading, setNotificationsLoading] = useState(false);
    const [reminderPrefs, setReminderPrefs] = useState<ReminderPreferences>({ day_of: true, before_due: true, overdue_daily: true });
    const [pendingKind, setPendingKind] = useState<keyof ReminderPreferences | null>(null);
    const [reminderTime, setReminderTimeState] = useState<ReminderTime>({ hour: 9, minute: 0 });
    const [soundEnabled, setSoundEnabled] = useState(false);
    const [timeDialogOpen, setTimeDialogOpen] = useState(false);
    const [savingTime, setSavingTime] = useState(false);

    useEffect(() => {
        let mounted = true;
        supabase.auth.getSession().then(({ data: { session } }) => {
            if (mounted) setEmail(session?.user?.email ?? null);
        });
        // Activate the checklist and subtask collections so CSV export includes them.
        void useNoteStore.getState().fetchListItems('');
        void useTaskStore.getState().fetchSubtasks('');
        getNotificationsEnabled().then((enabled) => {
            if (mounted) setNotificationsEnabled(enabled);
        });
        getReminderPreferences().then((prefs) => {
            if (mounted) setReminderPrefs(prefs);
        });
        getReminderTime().then((time) => {
            if (mounted) setReminderTimeState(time);
        });
        getReminderSoundEnabled().then((enabled) => {
            if (mounted) setSoundEnabled(enabled);
        });
        return () => { mounted = false; };
    }, []);

    // Detect permission revoked in the OS settings while the app was elsewhere:
    // re-check whenever this screen regains focus and reconcile the master toggle.
    useFocusEffect(useCallback(() => {
        let active = true;
        getEffectiveNotificationsEnabled().then((effective) => {
            if (!active) return;
            setNotificationsEnabled((prev) => {
                if (prev && !effective) {
                    setStatusMessage('Notifications are off in system settings. Re-enable them there, then turn this on.');
                }
                return effective;
            });
        });
        return () => { active = false; };
    }, []));

    const [signingOut, setSigningOut] = useState(false);

    const finishSignOut = async () => {
        const result = await wipeUserData();
        if (!result.cleared) setStatusMessage('Some data could not be cleared from this device.');
        // 'local' ends this device's session without needing the network.
        try { await supabase.auth.signOut({ scope: 'local' }); } catch { /* best effort */ }
        await clearStoredSession();
        // Make sure the app leaves the signed-in screens even if the call above failed.
        useAuthStore.getState().setSession(null);
    };

    // Signing out wipes this device's copy of the synced data, which would lose
    // changes that have not reached the server yet. Try to upload them first and
    // ask before discarding any that remain.
    const signOut = async () => {
        if (signingOut) return;
        setSigningOut(true);
        try {
            const remaining = await syncBeforeSignOut();
            if (remaining === 0) {
                await finishSignOut();
                return;
            }
            Alert.alert(
                'Changes not synced',
                `${remaining === 1 ? '1 change has' : `${remaining} changes have`} not reached the server yet. Signing out now will lose ${remaining === 1 ? 'it' : 'them'}. Stay signed in and reconnect to keep your changes.`,
                [
                    { text: 'Stay signed in', style: 'cancel' },
                    { text: 'Sign out and lose changes', style: 'destructive', onPress: () => { void finishSignOut(); } },
                ],
            );
        } finally {
            setSigningOut(false);
        }
    };

    const shareText = async (message: string, successMessage: string) => {
        try {
            const result = await Share.share({ message });
            setStatusMessage(result.action === Share.sharedAction ? successMessage : 'Sharing was cancelled.');
        } catch {
            setStatusMessage('Sharing was cancelled or unavailable.');
        }
    };

    const closePasswordDialog = () => {
        setPasswordDialogOpen(false);
        setNewPassword('');
        setConfirmPassword('');
        setPasswordError('');
    };

    const handleChangePassword = async () => {
        if (newPassword.length < 8) return setPasswordError('Password must be at least 8 characters.');
        if (newPassword !== confirmPassword) return setPasswordError('Passwords do not match.');
        setSavingPassword(true);
        setPasswordError('');
        const { error } = await supabase.auth.updateUser({ password: newPassword });
        setSavingPassword(false);
        if (error) return setPasswordError(error.message);
        closePasswordDialog();
        setStatusMessage('Password updated.');
    };

    const handleNotifications = async (enabled: boolean) => {
        setNotificationsLoading(true);
        try {
            const result = await setTaskNotificationsEnabled(enabled, tasks);
            if (!result.granted && enabled) {
                setStatusMessage(result.blocked ? NOTIFICATIONS_BLOCKED_MESSAGE : 'Notification permission was not granted.');
                return;
            }
            setNotificationsEnabled(enabled && result.granted);
            setStatusMessage(enabled
                ? 'Task reminders enabled on this device.'
                : 'Task notifications disabled.');
        } catch (error) {
            console.warn('Unable to change task notifications.', error);
            // Re-read the stored flag so the switch reflects what actually persisted.
            setNotificationsEnabled(await getNotificationsEnabled().catch(() => !enabled));
            setStatusMessage('Could not update notifications. Please try again.');
        } finally {
            setNotificationsLoading(false);
        }
    };

    const handleReminderKind = async (kind: keyof ReminderPreferences, enabled: boolean) => {
        const previous = reminderPrefs[kind];
        setPendingKind(kind);
        // Optimistic update so the switch feels responsive; reconcile persists it.
        setReminderPrefs((prev) => ({ ...prev, [kind]: enabled }));
        try {
            const next = await setTaskReminderKindEnabled(kind, enabled, tasks);
            setReminderPrefs(next);
        } catch (error) {
            console.warn('Unable to change reminder preference.', error);
            setReminderPrefs((prev) => ({ ...prev, [kind]: previous }));
            setStatusMessage('Could not update that reminder setting. Please try again.');
        } finally {
            setPendingKind(null);
        }
    };

    const handleSound = async (enabled: boolean) => {
        const previous = soundEnabled;
        setSoundEnabled(enabled);
        try {
            await setTaskReminderSoundEnabled(enabled, tasks);
        } catch (error) {
            console.warn('Unable to change reminder sound.', error);
            setSoundEnabled(previous);
            setStatusMessage('Could not update the reminder sound. Please try again.');
        }
    };

    const handleReminderTimeChange = async (date: Date) => {
        const time: ReminderTime = { hour: date.getHours(), minute: date.getMinutes() };
        const previousTime = reminderTime;
        setReminderTimeState(time);
        setSavingTime(true);
        try {
            const next = await setTaskReminderTime(time, tasks);
            setReminderTimeState(next);
        } catch (error) {
            console.warn('Unable to save reminder time.', error);
            setReminderTimeState(previousTime);
            setStatusMessage('Could not save the reminder time. Please try again.');
        } finally {
            setSavingTime(false);
        }
    };

    const reminderTimeLabel = useMemo(() => {
        const d = new Date();
        d.setHours(reminderTime.hour, reminderTime.minute, 0, 0);
        return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }, [reminderTime]);

    const reminderTimeValue = useMemo(() => {
        const d = new Date();
        d.setHours(reminderTime.hour, reminderTime.minute, 0, 0);
        return d;
    }, [reminderTime]);

    const exportData = async (kind: CsvKind) => {
        if (planUnknown || subscriptionState === 'free' || entitlementLoading) {
            setStatusMessage(planUnknown ? 'Your plan could not be checked. Connect and try again.' : 'CSV export is a Pro feature.');
            return;
        }
        const rows = kind === 'notes'
            ? noteRows(notes, archivedNotes, projects, listItems)
            : kind === 'tasks' ? taskRows(tasks, projects, subtasks) : projectRows(projects);
        const filename = `simpletracker-${kind}.csv`;
        const uri = `${FileSystem.cacheDirectory}${filename}`;
        try {
            await FileSystem.writeAsStringAsync(uri, toCsv(rows as Array<Record<string, unknown>>), { encoding: FileSystem.EncodingType.UTF8 });
            if (!(await Sharing.isAvailableAsync())) {
                setStatusMessage('File sharing is not available on this device.');
                return;
            }
            await Sharing.shareAsync(uri, { mimeType: 'text/csv', dialogTitle: `Share ${filename}` });
        } catch (error) {
            setStatusMessage(error instanceof Error ? error.message : 'Unable to export data.');
        } finally {
            // The export holds all of the user's data; don't leave it in the cache.
            await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
        }
    };

    const copyUserId = async () => {
        if (!userId) return;
        await Clipboard.setStringAsync(userId);
        setStatusMessage('User ID copied.');
    };

    const openSupportLink = async (url: string) => {
        try { await Linking.openURL(url); }
        catch { setStatusMessage('Unable to open that link.'); }
    };

    const themeLabel = themeMode === 'system' ? 'System default' : themeMode === 'light' ? 'Light' : 'Dark';
    const hasPro = !planUnknown && subscriptionState !== 'free';
    const subscriptionLabel = planUnknown ? 'Unavailable' : subscriptionState === 'canceling' ? 'Canceling' : subscriptionState === 'trialing' ? 'Trial' : hasPro ? 'Pro' : 'Free';
    const exportCounts = useMemo(() => ({ notes: notes.length + archivedNotes.length, tasks: tasks.length, projects: projects.length }), [notes, archivedNotes, tasks, projects]);

    return (
        <View className="flex-1" style={{ backgroundColor: theme.background }}>
            <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingTop: 20, paddingBottom: tabBarHeight + 24, gap: 12 }}>

                <Card className="overflow-hidden p-5">
                    <View className="mb-2 flex-row items-center justify-between gap-3">
                        <View><Text variant="titleLarge">Account</Text></View>
                        <View className="h-11 w-11 items-center justify-center rounded-2xl bg-primary-container dark:bg-primary-container-dark"><MaterialCommunityIcons name="account-outline" size={22} color={theme.primary} /></View>
                    </View>
                    <View className="flex-row items-center py-3">
                        <MaterialCommunityIcons name="email-outline" size={22} color={theme.onSurfaceVariant} />
                        <View className="min-w-0 flex-1 pl-3"><Text className="font-semibold" numberOfLines={1}>{email || 'Signed in'}</Text>{userId ? <Text variant="bodySmall" numberOfLines={1}>User ID: {userId}</Text> : null}</View>
                    </View>
                    <View className="mt-2 flex-row flex-wrap gap-2 border-t border-outline-variant pt-3 dark:border-outline-variant-dark">
                        <Button variant="tonal" compact icon={<MaterialCommunityIcons name="qrcode" size={17} color={theme.primary} />} disabled={!userId} onPress={() => setQrDialogOpen(true)}>My QR code</Button>
                        <Button variant="tonal" compact icon={<MaterialCommunityIcons name="content-copy" size={17} color={theme.primary} />} disabled={!userId} onPress={copyUserId}>Copy ID</Button>
                        <Button variant="outlined" compact icon={<MaterialCommunityIcons name="lock-reset" size={17} color={theme.primary} />} onPress={() => { setPasswordError(''); setPasswordDialogOpen(true); }}>Change password</Button>
                    </View>
                </Card>

                <Card className="overflow-hidden p-5">
                    <View className="mb-3 flex-row items-center justify-between gap-3"><View><Text variant="titleLarge">Plan</Text></View><Pill compact>{entitlementLoading ? 'Loading…' : subscriptionLabel}</Pill></View>
                    {entitlementError ? <Text variant="bodySmall" style={{ color: theme.error }}>{entitlementError}</Text> : null}
                    {planUnknown ? <Button variant="outlined" onPress={() => { void refreshEntitlement(); }}>Retry</Button> : subscriptionState === 'free' ? <Button variant="contained" icon={<MaterialCommunityIcons name="star-outline" size={18} color={theme.onPrimary} />} onPress={async () => { try { await redirectToCheckout(); await refreshEntitlement(); } catch (error) { setStatusMessage(error instanceof Error ? error.message : 'Unable to start checkout.'); } }}>Upgrade to Pro</Button> : <Button variant="outlined" icon={<MaterialCommunityIcons name="credit-card-outline" size={18} color={theme.primary} />} onPress={async () => { try { await redirectToBillingPortal(); await refreshEntitlement(); } catch (error) { setStatusMessage(error instanceof Error ? error.message : 'Unable to open billing.'); } }}>Manage subscription</Button>}
                    {entitlement?.current_period_end ? <Text variant="bodySmall" className="mt-2">Plan date: {new Date(entitlement.current_period_end).toLocaleDateString()}</Text> : null}
                </Card>

                <Card className="overflow-hidden p-5">
                    <View className="mb-3 flex-row items-center justify-between gap-3"><View><Text variant="titleLarge">Task notifications</Text></View><Switch accessibilityLabel="Task notifications" value={notificationsEnabled} onValueChange={handleNotifications} disabled={notificationsLoading} trackColor={{ false: theme.outline, true: theme.primary }} thumbColor={notificationsEnabled ? theme.primary : theme.surface} /></View>
                    {notificationsLoading ? <ActivityIndicator color={theme.primary} /> : <Text variant="bodySmall">Reminders for open tasks with a due date. Choose which reminders you want below.</Text>}
                    {notificationsEnabled ? (
                        <View className="mt-3 border-t border-outline-variant pt-1 dark:border-outline-variant-dark">
                            {([
                                ['day_of', 'Due-day reminder', `At ${reminderTimeLabel} on the day a task is due.`],
                                ['before_due', 'Before-due reminder', '15 minutes before a task with a specific time is due.'],
                                ['overdue_daily', 'Overdue reminder', `Every day at ${reminderTimeLabel} while a task remains overdue.`],
                            ] as const).map(([kind, title, description]) => (
                                <View key={kind} className="min-h-16 flex-row items-center justify-between gap-3 border-b border-outline-variant py-2 dark:border-outline-variant-dark">
                                    <View className="min-w-0 flex-1 gap-0.5"><Text variant="bodyLarge">{title}</Text><Text variant="bodySmall">{description}</Text></View>
                                    <Switch accessibilityLabel={title} value={reminderPrefs[kind]} onValueChange={(value) => handleReminderKind(kind, value)} disabled={pendingKind !== null} trackColor={{ false: theme.outline, true: theme.primary }} thumbColor={reminderPrefs[kind] ? theme.primary : theme.surface} />
                                </View>
                            ))}
                            <View className="min-h-16 flex-row items-center justify-between gap-3 border-b border-outline-variant py-2 dark:border-outline-variant-dark">
                                <View className="min-w-0 flex-1 gap-0.5"><Text variant="bodyLarge">Reminder time</Text><Text variant="bodySmall">When due-day and overdue reminders fire.</Text></View>
                                <Button variant="outlined" compact loading={savingTime} onPress={() => setTimeDialogOpen(true)} icon={<MaterialCommunityIcons name="clock-outline" size={18} color={theme.primary} />}>{reminderTimeLabel}</Button>
                            </View>
                            <View className="min-h-16 flex-row items-center justify-between gap-3 py-2">
                                <View className="min-w-0 flex-1 gap-0.5"><Text variant="bodyLarge">Sound</Text><Text variant="bodySmall">Play a sound with each reminder.</Text></View>
                                <Switch accessibilityLabel="Reminder sound" value={soundEnabled} onValueChange={handleSound} trackColor={{ false: theme.outline, true: theme.primary }} thumbColor={soundEnabled ? theme.primary : theme.surface} />
                            </View>
                        </View>
                    ) : null}
                </Card>

                <Card className="overflow-hidden p-5">
                    <View className="mb-3"><Text variant="titleLarge">Export data</Text><Text variant="bodySmall">All your data as CSV files.</Text></View>
                    {hasPro ? <View className="gap-2"><Button variant="outlined" compact onPress={() => exportData('notes')}>Notes ({exportCounts.notes})</Button><Button variant="outlined" compact onPress={() => exportData('tasks')}>Tasks ({exportCounts.tasks})</Button><Button variant="outlined" compact onPress={() => exportData('projects')}>Projects ({exportCounts.projects})</Button></View> : <View className="flex-row items-center gap-2"><MaterialCommunityIcons name="lock-outline" size={18} color={theme.onSurfaceVariant} /><Text variant="bodySmall">{planUnknown ? 'Your plan could not be checked. Connect and retry.' : 'Exports are available with Pro.'}</Text></View>}
                </Card>

                <Card className="overflow-hidden p-5">
                    <View className="mb-3 flex-row items-center justify-between gap-3"><View><Text variant="titleLarge">Appearance</Text></View><Pill compact icon={<MaterialCommunityIcons name="palette-outline" size={15} color={theme.onSurfaceVariant} />}>{themeLabel}</Pill></View>
                    {([['system', 'Use system setting'], ['light', 'Light'], ['dark', 'Dark']] as const).map(([value, title]) => <View key={value} className="min-h-16 flex-row items-center justify-between border-b border-outline-variant py-1 dark:border-outline-variant-dark"><View className="min-w-0 flex-1 gap-0.5"><Text variant="bodyLarge">{title}</Text></View><Radio checked={themeMode === value} onPress={() => setThemeMode(value)} accessibilityLabel={title} /></View>)}
                </Card>

                <Card className="overflow-hidden p-5">
                    <View className="mb-3 flex-row items-center justify-between gap-3"><View><Text variant="titleLarge">Support</Text></View><MaterialCommunityIcons name="help-circle-outline" size={22} color={theme.primary} /></View>
                    <View className="gap-2"><Button variant="outlined" compact icon={<MaterialCommunityIcons name="book-open-outline" size={18} color={theme.primary} />} onPress={() => openSupportLink(guidesUrl)}>Guides</Button><Button variant="outlined" compact icon={<MaterialCommunityIcons name="bug-outline" size={18} color={theme.primary} />} onPress={() => openSupportLink(bugUrl)}>Report a bug / Suggest a Feature</Button><Button variant="tonal" compact icon={<MaterialCommunityIcons name="share-variant-outline" size={18} color={theme.primary} />} onPress={() => shareText(`Try SimpleTracker: ${appUrl}`, 'App link ready to share.')}>Share app link</Button></View>
                </Card>

                <View className="mt-1 flex-row items-center justify-between gap-3 rounded-3xl border p-4" style={{ backgroundColor: theme.errorContainer, borderColor: theme.error }}><View className="min-w-0 flex-1 gap-1"><Text variant="title">Sign out</Text><Text variant="bodySmall" style={{ color: theme.onErrorContainer }}>Local synced data will be cleared from this device.</Text></View><Button variant="outlined" compact icon={<MaterialCommunityIcons name="logout" size={18} color={theme.error} />} textClassName="text-error dark:text-error-dark" className="border-error dark:border-error-dark" onPress={signOut} disabled={signingOut}>{signingOut ? 'Syncing…' : 'Sign out'}</Button></View>
                <Divider className="mt-2" /><Text variant="bodySmall" className="mb-2 text-center">Theme preferences are saved on this device.</Text>
            </ScrollView>

            <Dialog visible={passwordDialogOpen} onDismiss={closePasswordDialog} title="Change password" actions={<><Button variant="text" compact onPress={closePasswordDialog}>Cancel</Button><Button compact loading={savingPassword} onPress={handleChangePassword}>Update</Button></>}>
                <TextField label="New password" placeholder="At least 8 characters" value={newPassword} onChangeText={setNewPassword} secureTextEntry autoCapitalize="none" className="mb-3" error={!!passwordError} />
                <TextField label="Confirm new password" placeholder="Enter it again" value={confirmPassword} onChangeText={setConfirmPassword} secureTextEntry autoCapitalize="none" error={!!passwordError} helperText={passwordError || 'You will stay signed in on this device.'} />
            </Dialog>
            <Dialog visible={qrDialogOpen} onDismiss={() => setQrDialogOpen(false)} title="My user ID" actions={<><Button variant="text" compact onPress={() => setQrDialogOpen(false)}>Close</Button><Button compact onPress={copyUserId}>Copy ID</Button></>}>
                <View className="items-center gap-3"><QRCode value={userId || ''} size={190} backgroundColor={theme.surface} color={theme.onSurface} /><Text variant="bodySmall" className="text-center">{userId}</Text></View>
            </Dialog>
            {Platform.OS === 'android' && timeDialogOpen ? (
                <DateTimePicker
                    mode="time"
                    display="default"
                    presentation="dialog"
                    value={reminderTimeValue}
                    accentColor={theme.primary}
                    onValueChange={(_, value) => {
                        setTimeDialogOpen(false);
                        void handleReminderTimeChange(value);
                    }}
                    onDismiss={() => setTimeDialogOpen(false)}
                />
            ) : null}
            {Platform.OS !== 'android' ? (
                <Dialog
                    visible={timeDialogOpen}
                    onDismiss={() => setTimeDialogOpen(false)}
                    title="Reminder time"
                    actions={<Button compact onPress={() => setTimeDialogOpen(false)}>Done</Button>}
                >
                    <View className="items-center">
                        <DateTimePicker
                            mode="time"
                            display="inline"
                            presentation="inline"
                            value={reminderTimeValue}
                            accentColor={theme.primary}
                            themeVariant={effectiveTheme}
                            onValueChange={(_, value) => { void handleReminderTimeChange(value); }}
                        />
                    </View>
                </Dialog>
            ) : null}
            <Snackbar visible={!!statusMessage} onDismiss={() => setStatusMessage('')} actionLabel={statusMessage === NOTIFICATIONS_BLOCKED_MESSAGE ? 'Open settings' : 'Dismiss'} onAction={() => { if (statusMessage === NOTIFICATIONS_BLOCKED_MESSAGE) Linking.openSettings().catch(() => undefined); setStatusMessage(''); }} bottomOffset={tabBarHeight + 24}>{statusMessage}</Snackbar>
        </View>
    );
}
