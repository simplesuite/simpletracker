import React from 'react';
import { desktopQuery } from '../lib/useDesktopLayout';
import { Switch, alpha } from "@mui/material";
import { useGlobalStore, dialogPaperStyles } from "../store/globalStore";
import { useModalStore } from "../store/modalStore";
import { useNavigate } from "react-router-dom";
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import DarkModeIcon from '@mui/icons-material/DarkMode';
import NotificationsIcon from '@mui/icons-material/Notifications';
import LockResetIcon from '@mui/icons-material/LockReset';
import LogoutIcon from '@mui/icons-material/Logout';
import LockIcon from '@mui/icons-material/Lock';
import DownloadIcon from '@mui/icons-material/Download';
import StarIcon from '@mui/icons-material/Star';
import ManageAccountsIcon from '@mui/icons-material/ManageAccounts';
import Chip from '@mui/material/Chip';
import { supabase, getSupabaseStorageKey } from "../lib/supabase";
import { clearLocalData, syncBeforeSignOut, toCsv } from '@simpletracker/core';
import { redirectToCheckout, redirectToBillingPortal, useEntitlement } from "../lib/checkout";
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import QrCodeIcon from '@mui/icons-material/QrCode';
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import { QRCodeSVG } from 'qrcode.react';
import ChangePassword from './modals/ChangePassword';
import { useTheme } from "@mui/material/styles";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useIsOffline } from "./extras/OfflineAlert";
import CloseIcon from '@mui/icons-material/Close';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import BugReportIcon from '@mui/icons-material/BugReport';
import IconButton from "@mui/material/IconButton";
import DialogActions from '@mui/material/DialogActions';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import { useNotificationStore } from '../store/notificationStore';
import { notificationsSupported, requestNotificationPermission } from '../lib/notifications';
import { pushSupported, subscribeToPush, unsubscribeFromPush } from '../lib/pushSubscription';
import { useNoteStore } from '@simpletracker/core';
import { useTaskStore } from '@simpletracker/core';
import { useProjectStore } from '@simpletracker/core';
import IosShareIcon from '@mui/icons-material/IosShare';
import Divider from '@mui/material/Divider';
import ConnectionCard from './subcomponents/ConnectionCard';
import UserAvatar from './subcomponents/UserAvatar';

const settingsContentSx = {
    display: 'contents',
    [desktopQuery]: { display: 'block', minWidth: 0 },
};

const settingsActionRowsSx = {
    [desktopQuery]: {
        flexDirection: 'column',
        '&& > .MuiButton-root': {
            m: 0, minHeight: 44, px: 1, py: 1, justifyContent: 'flex-start', textAlign: 'left',
            width: '100%', border: 0, borderRadius: 0,
            '&:not(.Mui-disabled)': { color: 'text.primary' },
            '& .MuiButton-startIcon': { color: 'text.secondary' },
            '&:hover': { bgcolor: 'action.hover' },
            '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
        },
        '&& > .MuiButton-root + .MuiButton-root': { borderTop: 1, borderColor: 'divider' },
    },
};

function downloadCsv(filename: string, rows: Array<Record<string, unknown>>) {
    const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    try {
        link.click();
    } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
}

export default function SettingsPage() {
    const offline = useIsOffline();
    const theme = useTheme();
    const bigger = useMediaQuery(theme.breakpoints.up('sm'));
    const [slideCheck, setSlideCheck] = React.useState(false);
    const currentTheme = useGlobalStore(s => s.themeAtom);
    const setTheme = useGlobalStore(s => s.setThemeAtom);
    const setOpenChangePassword = useModalStore(s => s.setOpenChangePassword);
    const setSnackText = useGlobalStore(s => s.setSnackBarText);
    const setSnackSev = useGlobalStore(s => s.setSnackBarSeverity);
    const setSnackOpen = useGlobalStore(s => s.setSnackBarOpen);
    const currentUserDetails = useGlobalStore(s => s.currentUser);
    const [qrOpen, setQrOpen] = React.useState(false);
    const notificationsEnabled = useNotificationStore(s => s.enabled);
    const setNotificationsEnabled = useNotificationStore(s => s.setEnabled);
    const setNotificationsPrompted = useNotificationStore(s => s.setPrompted);
    const showNotificationsSetting = notificationsSupported();

    const [checkoutLoading, setCheckoutLoading] = React.useState(false);
    const [billingLoading, setBillingLoading] = React.useState(false);
    const { entitlement, subscriptionState, loading: entitlementLoading } = useEntitlement();
    const hasPro = entitlementLoading || subscriptionState !== 'free';

    const notes = useNoteStore(s => s.notes);
    const archivedNotes = useNoteStore(s => s.archivedNotes);
    const tasks = useTaskStore(s => s.tasks);
    const projects = useProjectStore(s => s.projects);

    const formatDate = (ts: number) => new Date(ts).toISOString();

    const notesCSVData = React.useMemo(() => {
        const allNotes = [...notes, ...archivedNotes];
        return allNotes.map(n => ({
            title: n.title,
            body: n.body,
            type: n.noteType,
            project: projects.find(p => p.recordID === n.projectID)?.name || '',
            archived: n.archived ? 'Yes' : 'No',
            pinned: n.pinned ? 'Yes' : 'No',
            createdAt: formatDate(n.createdAt),
            updatedAt: formatDate(n.updatedAt),
        }));
    }, [notes, archivedNotes, projects]);

    const tasksCSVData = React.useMemo(() => {
        return tasks.map(t => ({
            title: t.title,
            body: t.body,
            status: t.status,
            project: projects.find(p => p.recordID === t.projectID)?.name || '',
            dueDate: t.dueDate ? formatDate(t.dueDate) : '',
            isRecurring: t.isRecurring ? 'Yes' : 'No',
            recurrenceInterval: t.recurrenceInterval ?? '',
            recurrenceUnit: t.recurrenceUnit ?? '',
            completedAt: t.completedAt ? formatDate(t.completedAt) : '',
            createdAt: formatDate(t.createdAt),
            updatedAt: formatDate(t.updatedAt),
        }));
    }, [tasks, projects]);

    const projectsCSVData = React.useMemo(() => {
        return projects.map(p => ({
            name: p.name,
            description: p.description,
            createdAt: formatDate(p.createdAt),
            updatedAt: formatDate(p.updatedAt),
        }));
    }, [projects]);

    const [permissionMismatch, setPermissionMismatch] = React.useState(false);
    React.useEffect(() => {
        const check = () => {
            if (notificationsEnabled && notificationsSupported() && Notification.permission !== 'granted') {
                setPermissionMismatch(true);
            } else {
                setPermissionMismatch(false);
            }
        };
        check();
        const handleVisibility = () => {
            if (document.visibilityState === 'visible') check();
        };
        document.addEventListener('visibilitychange', handleVisibility);
        return () => document.removeEventListener('visibilitychange', handleVisibility);
    }, [notificationsEnabled]);

    const handleFixPermission = async () => {
        if (Notification.permission === 'denied') {
            setSnackSev('info');
            setSnackText('Please enable notifications in your device/browser settings');
            setSnackOpen(true);
        } else {
            const granted = await requestNotificationPermission();
            if (granted) {
                setPermissionMismatch(false);
                setSnackSev('success');
                setSnackText('Notifications re-enabled!');
                setSnackOpen(true);
            } else {
                setSnackSev('warning');
                setSnackText('Permission denied — enable in device settings');
                setSnackOpen(true);
            }
        }
    };

    const handleShareApp = async () => {
        const appUrl = 'https://tracker.simplesuite.dev';
        if (navigator.share) {
            try {
                await navigator.share({ title: 'simpleTracker', url: appUrl });
            } catch { /* cancelled */ }
        } else {
            await navigator.clipboard.writeText(appUrl)
                .then(() => { setSnackSev('success'); setSnackText('App link copied!'); setSnackOpen(true); })
                .catch(() => { setSnackSev('error'); setSnackText('Failed to copy link'); setSnackOpen(true); });
        }
    };

    const handleUpgrade = async () => {
        setCheckoutLoading(true);
        try { await redirectToCheckout(); }
        catch (err: any) { setSnackSev('error'); setSnackText(err.message || 'Failed to start checkout'); setSnackOpen(true); setCheckoutLoading(false); }
    };

    const handleManageBilling = async () => {
        setBillingLoading(true);
        try { await redirectToBillingPortal(); }
        catch (err: any) { setSnackSev('error'); setSnackText(err.message || 'Failed to open billing portal'); setSnackOpen(true); setBillingLoading(false); }
    };

    const handleThemeToggle = () => {
        const newDark = !slideCheck;
        setSlideCheck(newDark);
        const mode = newDark ? 'dark' : 'light';
        setTheme(mode);
        localStorage.setItem('userTheme', mode);
        // Keep the PWA status-bar / browser chrome color in sync with the theme
        const themeColorMeta = document.querySelector('meta[name="theme-color"]');
        if (themeColorMeta) themeColorMeta.setAttribute('content', newDark ? '#161719' : '#f8fafc');
        setSnackSev('success');
        setSnackText(newDark ? 'Dark mode activated!' : 'Set to light mode.');
        setSnackOpen(true);
    };

    const handleNotificationsToggle = async () => {
        if (!notificationsEnabled) {
            const granted = await requestNotificationPermission();
            if (granted) {
                setNotificationsEnabled(true);
                setNotificationsPrompted(true);
                // Also subscribe to server-side push notifications
                let pushOk = false;
                if (pushSupported()) {
                    pushOk = await subscribeToPush();
                    if (pushOk) {
                        useNotificationStore.getState().setPushEnabled(true);
                    }
                }
                if (pushOk) {
                    setSnackSev('success');
                    setSnackText('Notifications enabled');
                } else {
                    useNotificationStore.getState().setPushEnabled(false);
                    setSnackSev('warning');
                    setSnackText('Local notifications are on, but push is not enabled, so you will not be notified when the app is closed.');
                }
                setSnackOpen(true);
            } else {
                setSnackSev('warning');
                setSnackText('Notification permission denied by browser');
                setSnackOpen(true);
            }
        } else {
            setNotificationsEnabled(false);
            // Also unsubscribe from server-side push
            if (pushSupported()) {
                await unsubscribeFromPush();
                useNotificationStore.getState().setPushEnabled(false);
            }
            setSnackSev('success');
            setSnackText('Notifications disabled');
            setSnackOpen(true);
        }
    };

    // Sign-out wipes this browser's copy of the synced data. Changes that have not
    // reached the server yet would be lost with it, so try to upload them first
    // and ask before discarding any that remain.
    const [signingOut, setSigningOut] = React.useState(false);
    const [unsyncedCount, setUnsyncedCount] = React.useState(0);
    const [discardOpen, setDiscardOpen] = React.useState(false);

    async function finishSignOut() {
        // Remove this browser's push subscription (and its server row) while we
        // still have a session. Best effort: never block sign-out on it.
        try {
            if (pushSupported()) {
                await Promise.race([
                    unsubscribeFromPush(),
                    new Promise((resolve) => setTimeout(resolve, 5000)),
                ]);
                useNotificationStore.getState().setPushEnabled(false);
            }
        } catch (err) {
            console.warn('[push] Failed to unsubscribe during sign-out:', err);
        }
        const result = await clearLocalData();
        if (!result.cleared) {
            setSnackSev('warning');
            setSnackText('Some data could not be cleared from this browser.');
            setSnackOpen(true);
        }
        try { await supabase.auth.signOut(); } catch { /* ignore network errors */ }
        // Always clear local session so logout works even when offline
        localStorage.removeItem(getSupabaseStorageKey());
        navigate("/login", { replace: true });
    }

    React.useEffect(() => { setSlideCheck(currentTheme === 'dark'); }, [currentTheme]);

    const navigate = useNavigate();
    const fnLogout = async () => {
        if (signingOut) return;
        setSigningOut(true);
        try {
            const remaining = await syncBeforeSignOut();
            if (remaining > 0) {
                setUnsyncedCount(remaining);
                setDiscardOpen(true);
                return;
            }
            await finishSignOut();
        } finally {
            setSigningOut(false);
        }
    };
    const confirmDiscardAndSignOut = async () => {
        setDiscardOpen(false);
        setSigningOut(true);
        try {
            await finishSignOut();
        } finally {
            setSigningOut(false);
        }
    };

    const copyUserID = async () => {
        await navigator.clipboard.writeText(currentUserDetails.recordID)
            .then(() => { setSnackSev('success'); setSnackText('User ID copied'); setSnackOpen(true); })
            .catch(() => { setSnackSev('error'); setSnackText('Something went wrong'); setSnackOpen(true); });
    };

    React.useEffect(() => { window.scrollTo(0, 0); }, []);

    if (entitlementLoading) {
        return <Box sx={{ display: "flex", justifyContent: "center", alignItems: "center", mt: 8 }}><CircularProgress /></Box>;
    }

    const subscriptionLabel = subscriptionState === 'active' ? 'Pro'
        : subscriptionState === 'trialing' ? 'Trial'
            : subscriptionState === 'canceling' ? 'Canceling' : 'Free';
    const subscriptionColor: 'success' | 'info' | 'warning' | 'default' =
        subscriptionState === 'active' ? 'success'
            : subscriptionState === 'trialing' ? 'info'
                : subscriptionState === 'canceling' ? 'warning' : 'default';

    return (
        <>
            <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", pb: 4 }}>
                <Stack spacing={2.5} sx={{
                    alignItems: "stretch",
                    maxWidth: 560, width: '100%',
                    [desktopQuery]: {
                        maxWidth: 1040, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', alignItems: 'stretch',
                        '&& > *': { m: 0, minWidth: 0 },
                        '& > .MuiPaper-root:not(.MuiAlert-root)': {
                            p: 0, py: 2.5, borderBottom: 1, borderColor: 'divider',
                            borderRadius: 0, boxShadow: 'none', background: 'transparent',
                        },
                        '& > .settings-row': {
                            display: 'grid', gridTemplateColumns: 'minmax(160px, 26%) minmax(0, 1fr)',
                            alignItems: 'start', gap: 2.5,
                        },
                        '& .settings-heading': {
                            m: 0, color: 'text.primary', fontSize: 16, fontWeight: 700, textTransform: 'none',
                        },
                    },
                }}>

                    {/* ─── Connection Card ─── */}
                    <ConnectionCard />

                    {/* ─── Profile Card ─── */}
                    <Paper elevation={4} className="settings-row" sx={{ borderRadius: "20px", p: 3 }}>
                        <Box sx={{
                            display: 'flex', alignItems: 'center', gap: 2.5, mb: 2.5,
                            [desktopQuery]: { gap: 1.25, mb: 0, minWidth: 0 },
                        }}>
                            <UserAvatar
                                user={currentUserDetails}
                                sx={{
                                    width: 72,
                                    height: 72,
                                    fontSize: '1.6rem',
                                    boxShadow: `0 4px 14px ${alpha(theme.palette.primary.main, 0.25)}`,
                                    [desktopQuery]: { width: 40, height: 40, fontSize: 14, boxShadow: 'none' },
                                }}
                            />
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                                <Typography variant="h6" sx={{ fontWeight: 700, lineHeight: 1.2, [desktopQuery]: { fontSize: 16 } }}
                                    noWrap title={currentUserDetails.fullName || undefined}>
                                    {currentUserDetails.fullName || 'User'}
                                </Typography>
                            </Box>
                        </Box>
                        <Divider sx={{ mb: 2, [desktopQuery]: { display: 'none' } }} />
                        <Stack direction="row" spacing={1.5} sx={{
                            [desktopQuery]: {
                                flexWrap: 'wrap', rowGap: 1, justifyContent: 'flex-start',
                                '& > .MuiButton-root': { flex: '0 1 auto', borderColor: 'divider' },
                            },
                        }}>
                            <Button
                                variant="outlined" startIcon={<QrCodeIcon />}
                                onClick={() => setQrOpen(true)}
                                sx={{ textTransform: 'none', borderRadius: 2, flex: 1 }}
                            >
                                My QR Code
                            </Button>
                            <Button
                                variant="outlined" startIcon={<LogoutIcon />}
                                onClick={fnLogout}
                                disabled={signingOut}
                                color="error"
                                sx={{ textTransform: 'none', borderRadius: 2, flex: 1 }}
                            >
                                {signingOut ? 'Syncing…' : 'Log Out'}
                            </Button>
                        </Stack>
                    </Paper>

                    {/* ─── Upgrade Banner (free only) ─── */}
                    {subscriptionState === 'free' && (
                        <Paper elevation={4} sx={{
                            borderRadius: "20px",
                            p: 3,
                            background: `linear-gradient(135deg, ${alpha(theme.palette.primary.main, 0.06)}, ${alpha(theme.palette.secondary.main, 0.06)})`,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 2,
                        }}>
                            <StarIcon sx={{ color: theme.palette.primary.main, fontSize: 28 }} />
                            <Box sx={{ flex: 1 }}>
                                <Typography variant="body1" sx={{ fontWeight: 700 }}>Upgrade to Pro</Typography>
                                <Typography variant="caption" color="text.secondary">Unlock exports, sharing & more</Typography>
                            </Box>
                            <Button
                                variant="contained" onClick={handleUpgrade}
                                disabled={offline || checkoutLoading}
                                sx={{ borderRadius: 2, textTransform: 'none', fontWeight: 600 }}
                            >
                                {checkoutLoading ? 'Loading...' : 'Upgrade'}
                            </Button>
                        </Paper>
                    )}
                    {subscriptionState === 'canceling' && (
                        <Alert severity="info" sx={{ borderRadius: "20px" }}>
                            Plan active until {entitlement?.current_period_end
                                ? new Date(entitlement.current_period_end).toLocaleDateString()
                                : 'end of billing period'}
                        </Alert>
                    )}

                    {/* ─── Preferences Card ─── */}
                    <Paper elevation={4} className="settings-row" sx={{ borderRadius: "20px", p: 3 }}>
                        <Typography className="settings-heading" component="h2" color="text.secondary" variant="subtitle2" sx={{ fontWeight: 800, mb: 2.5, textTransform: 'uppercase' }}>
                            Preferences
                        </Typography>

                        <Box sx={settingsContentSx}>
                            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', [desktopQuery]: { minHeight: 44 } }}>
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                                    <DarkModeIcon sx={{ color: theme.palette.mode === 'dark' ? '#90caf9' : '#5c6bc0', fontSize: 22, [desktopQuery]: { color: 'text.secondary' } }} />
                                    <Box>
                                        <Typography variant="body2" sx={{ fontWeight: 600 }}>Dark Mode</Typography>
                                        <Typography variant="caption" color="text.secondary" sx={{ [desktopQuery]: { display: 'none' } }}>Easier on the eyes</Typography>
                                    </Box>
                                </Box>
                                <Switch size="small" checked={slideCheck} onChange={handleThemeToggle} slotProps={{ input: { 'aria-label': 'Dark mode' } }} />
                            </Box>

                            {showNotificationsSetting && (
                                <>
                                    <Divider sx={{ my: 2, [desktopQuery]: { my: 1 } }} />
                                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                                            <NotificationsIcon sx={{ color: '#f57c00', fontSize: 22, [desktopQuery]: { color: 'text.secondary' } }} />
                                            <Box>
                                                <Typography variant="body2" sx={{ fontWeight: 600 }}>Task Notifications</Typography>
                                                <Typography variant="caption" color="text.secondary">Daily reminders for due tasks</Typography>
                                            </Box>
                                        </Box>
                                        <Switch size="small" checked={notificationsEnabled} onChange={handleNotificationsToggle}
                                            slotProps={{ input: { 'aria-label': 'Task notifications' } }} />
                                    </Box>
                                    {permissionMismatch && (
                                        <Alert
                                            severity="warning"
                                            sx={{ borderRadius: 2, mt: 2 }}
                                            action={
                                                <Button color="inherit" onClick={handleFixPermission}>
                                                    {Notification.permission === 'denied' ? 'How to fix' : 'Allow'}
                                                </Button>
                                            }
                                        >
                                            Notifications blocked at system level
                                        </Alert>
                                    )}
                                </>
                            )}
                        </Box>
                    </Paper>

                    {/* ─── Account Card ─── */}
                    <Paper elevation={4} className="settings-row" sx={{ borderRadius: "20px", p: 3 }}>
                        <Box sx={{
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2.5,
                            [desktopQuery]: { flexWrap: 'wrap', justifyContent: 'flex-start', gap: 1, mb: 0 },
                        }}>
                            <Typography className="settings-heading" component="h2" color="text.secondary" variant="subtitle2" sx={{ fontWeight: 800, textTransform: 'uppercase' }}>
                                Account
                            </Typography>
                            <Chip
                                label={subscriptionLabel}
                                size="small"
                                color={subscriptionColor}
                                variant={subscriptionState === 'free' ? 'outlined' : 'filled'}
                            />
                        </Box>

                        <Stack spacing={1.5} sx={settingsActionRowsSx}>
                            {subscriptionState !== 'free' && (
                                <Button
                                    variant="outlined" fullWidth startIcon={<ManageAccountsIcon />}
                                    color='primary'
                                    onClick={handleManageBilling} disabled={offline || billingLoading}
                                    sx={{ justifyContent: 'flex-start', textTransform: 'none', borderRadius: 2, py: 1.2 }}
                                >
                                    {billingLoading ? 'Redirecting...' : 'Manage Subscription'}
                                </Button>
                            )}
                            <Button
                                color='primary'
                                variant="outlined" fullWidth startIcon={<LockResetIcon />}
                                onClick={() => setOpenChangePassword(true)} disabled={offline}
                                sx={{ justifyContent: 'flex-start', textTransform: 'none', borderRadius: 2, py: 1.2 }}
                            >
                                Change Password
                            </Button>
                        </Stack>
                    </Paper>

                    {/* ─── Export Card ─── */}
                    <Paper elevation={4} className="settings-row" sx={{ borderRadius: "20px", p: 3 }}>
                        <Box sx={settingsContentSx}>
                            <Typography className="settings-heading" component="h2" color="text.secondary" variant="subtitle2" sx={{ fontWeight: 800, mb: 1, textTransform: 'uppercase' }}>
                                Export Data
                            </Typography>
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2.5, [desktopQuery]: { mb: 0, mt: 0.5 } }}>
                                Download your data as CSV files
                            </Typography>
                        </Box>

                        {hasPro ? (
                            <Stack direction={bigger ? "row" : "column"} spacing={1.5} sx={settingsActionRowsSx}>
                                <Button
                                    color='secondary'
                                    onClick={() => downloadCsv("simpletracker-notes.csv", notesCSVData)}
                                    variant="outlined" startIcon={<DownloadIcon />}
                                    sx={{ textDecoration: 'none', textTransform: 'none', borderRadius: 2 }}
                                >
                                    Notes ({notesCSVData.length})
                                </Button>
                                <Button
                                    color='secondary'
                                    onClick={() => downloadCsv("simpletracker-tasks.csv", tasksCSVData)}
                                    variant="outlined" startIcon={<DownloadIcon />}
                                    sx={{ textDecoration: 'none', textTransform: 'none', borderRadius: 2 }}
                                >
                                    Tasks ({tasksCSVData.length})
                                </Button>
                                <Button
                                    color='secondary'
                                    onClick={() => downloadCsv("simpletracker-projects.csv", projectsCSVData)}
                                    variant="outlined" startIcon={<DownloadIcon />}
                                    sx={{ textDecoration: 'none', textTransform: 'none', borderRadius: 2 }}
                                >
                                    Projects ({projectsCSVData.length})
                                </Button>
                            </Stack>
                        ) : (
                            <Box sx={{
                                display: 'flex', alignItems: 'center', gap: 1.5, p: 2, borderRadius: 2,
                                bgcolor: alpha(theme.palette.action.disabled, 0.04),
                                [desktopQuery]: { bgcolor: 'transparent', px: 0, py: 1 },
                            }}>
                                <LockIcon sx={{ color: 'text.disabled', fontSize: 20 }} />
                                <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
                                    Exports are a Pro feature
                                </Typography>
                                <Chip label="Pro" size="small" variant="outlined" />
                            </Box>
                        )}
                    </Paper>

                    {/* ─── Support Card ─── */}
                    <Paper elevation={4} className="settings-row" sx={{ borderRadius: "20px", p: 3 }}>
                        <Typography className="settings-heading" component="h2" color="text.secondary" variant="subtitle2" sx={{ fontWeight: 800, mb: 2.5, textTransform: 'uppercase' }}>
                            Support
                        </Typography>

                        <Stack direction={bigger ? "row" : "column"} spacing={1.5} sx={settingsActionRowsSx}>
                            <Button
                                color='primary'
                                variant="outlined" startIcon={<MenuBookIcon />}
                                component="a" href="https://simplesuite.dev/guides" target="_blank" rel="noopener noreferrer"
                                sx={{ textTransform: 'none', borderRadius: 2, textDecoration: 'none' }}
                            >
                                Guides
                            </Button>
                            <Button
                                color='primary'
                                variant="outlined" startIcon={<BugReportIcon />}
                                component="a" href="https://github.com/simplesuite/simpletracker/issues" target="_blank" rel="noopener noreferrer"
                                sx={{ textTransform: 'none', borderRadius: 2, textDecoration: 'none' }}
                            >
                                Report Bug
                            </Button>
                            <Button
                                color='primary'
                                variant="outlined" startIcon={<IosShareIcon />}
                                onClick={handleShareApp}
                                sx={{ textTransform: 'none', borderRadius: 2 }}
                            >
                                Share App
                            </Button>
                        </Stack>
                    </Paper>

                </Stack>
            </Box>

            <ChangePassword />
            <Dialog open={discardOpen} onClose={() => setDiscardOpen(false)} slotProps={{ paper: bigger ? dialogPaperStyles : undefined }}>
                <DialogTitle>Changes not synced</DialogTitle>
                <DialogContent>
                    <Typography>
                        {unsyncedCount === 1
                            ? '1 change has not reached the server yet.'
                            : `${unsyncedCount} changes have not reached the server yet.`}
                        {' '}Logging out now will lose {unsyncedCount === 1 ? 'it' : 'them'}. Stay signed in and reconnect to keep your changes.
                    </Typography>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setDiscardOpen(false)}>Stay signed in</Button>
                    <Button color="error" onClick={confirmDiscardAndSignOut}>Log out and lose changes</Button>
                </DialogActions>
            </Dialog>
            <Dialog
                open={qrOpen}
                onClose={() => setQrOpen(false)}
                fullScreen={!bigger}
                slotProps={{ paper: bigger ? dialogPaperStyles : undefined }}
            >
                <Box sx={{ bgcolor: 'background.paper', height: '100%' }} component="form" onSubmit={(event) => { event.preventDefault(); copyUserID(); setQrOpen(false); }}>
                    <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        My User ID<IconButton onClick={() => setQrOpen(false)}><CloseIcon /></IconButton>
                    </DialogTitle>
                    <DialogContent sx={{ textAlign: 'center', pb: 3 }} dividers>
                        <QRCodeSVG value={currentUserDetails.recordID} size={200} />
                        <Typography variant="body2" color="text.secondary" sx={{ mt: 2, wordBreak: 'break-all' }}>
                            {currentUserDetails.recordID}
                        </Typography>
                        <DialogActions>
                            <Button sx={{ mt: 1 }} fullWidth variant="contained" type="submit" startIcon={<ContentCopyIcon />}>
                                Copy to Clipboard
                            </Button>
                        </DialogActions>
                    </DialogContent>
                </Box>
            </Dialog>
        </>
    );
}
