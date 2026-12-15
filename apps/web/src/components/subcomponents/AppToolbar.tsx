import * as React from 'react';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Tooltip from '@mui/material/Tooltip';
import { alpha } from '@mui/material/styles';
import { Link as RouterLink } from 'react-router-dom';
import logo from '../../logo.png'
import { useGlobalStore } from "../../store/globalStore";
import IconButton from "@mui/material/IconButton";
import RefreshIcon from '@mui/icons-material/Refresh';
import Chip from '@mui/material/Chip';
import CloudOffIcon from '@mui/icons-material/CloudOff';
import SyncIcon from '@mui/icons-material/Sync';
import { useOfflineStore, refreshAllData } from '@simpletracker/core';
import { keyframes } from '@mui/system';
import { desktopToolbarHeight } from '../../lib/useDesktopLayout';

const spin = keyframes`
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
`;

export default function AppToolbar({ desktop = false }: { desktop?: boolean }) {
    const currentTheme = useGlobalStore(s => s.themeAtom);
    const isOnline = useOfflineStore(s => s.isOnline);
    const pendingCount = useOfflineStore(s => s.pendingCount);
    const isSyncing = useOfflineStore(s => s.isSyncing);
    const lastSyncError = useOfflineStore(s => s.lastSyncError);
    const [refreshing, setRefreshing] = React.useState(false);

    async function handleRefresh() {
        setRefreshing(true);
        try {
            // refreshAllData does a real server reconcile; the fetch* actions
            // only activate observables and are a no-op once active.
            await refreshAllData();
        } catch (err) {
            console.warn('Refresh failed:', err);
        }
        setRefreshing(false);
    }

    const renderConnectivityIndicator = () => {
        // Offline state: show offline chip with pending count if any
        if (!isOnline) {
            const label = pendingCount > 0 ? `Offline · ${pendingCount} pending` : 'Offline';
            return (
                <Chip
                    icon={<CloudOffIcon />}
                    label={label}
                    size="small"
                    color="warning"
                    variant="outlined"
                    sx={{ mr: 1 }}
                    aria-label={label}
                />
            );
        }

        // Online and syncing: show syncing chip with animation and pending count
        if (isSyncing) {
            const label = `Syncing${pendingCount > 0 ? ` ${pendingCount}` : ''}...`;
            return (
                <Chip
                    icon={
                        <SyncIcon
                            sx={{ animation: `${spin} 1s linear infinite` }}
                        />
                    }
                    label={label}
                    size="small"
                    color="info"
                    variant="outlined"
                    sx={{ mr: 1 }}
                    aria-label={label}
                />
            );
        }

        // Online with pending mutations (not yet syncing): show pending badge
        if (pendingCount > 0) {
            return (
                <Chip
                    icon={<SyncIcon fontSize="small" />}
                    label={lastSyncError || `${pendingCount} pending`}
                    size="small"
                    color={lastSyncError ? 'error' : 'warning'}
                    variant="outlined"
                    sx={{ mr: 1, maxWidth: 220 }}
                    aria-label={lastSyncError || `${pendingCount} pending mutations`}
                />
            );
        }

        return null;
    };

    const refreshButton = (
        <IconButton
            size='small'
            onClick={handleRefresh}
            disabled={refreshing}
            aria-label="Refresh data"
        >
            <RefreshIcon sx={refreshing ? { animation: `${spin} 1s linear infinite` } : undefined} />
        </IconButton>
    );

    if (desktop) {
        return (
            <AppBar position="sticky" color="inherit" elevation={0} sx={theme => ({
                pt: 'env(safe-area-inset-top, 0px)', backdropFilter: 'blur(12px)',
                bgcolor: alpha(theme.palette.background.paper, 0.88), borderBottom: 1, borderColor: 'divider',
            })}>
                <Toolbar disableGutters variant="dense" sx={{
                    minHeight: desktopToolbarHeight, width: '100%', maxWidth: 1920, mx: 'auto', px: 3,
                    justifyContent: 'space-between', gap: 1,
                }}>
                    <Link component={RouterLink} to="/notes" color="inherit" underline="none" aria-label="simpleTracker"
                        sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, whiteSpace: 'nowrap' }}>
                        <Box component="img" src={logo} alt="" sx={{ width: 30, height: 30, objectFit: 'contain' }} />
                        <Typography component="span" variant="h6" sx={{ fontWeight: 300 }}>
                            simple<Typography component="span" variant="inherit" fontWeight={700}
                                sx={{ color: theme => theme.palette.primary[theme.palette.mode === 'dark' ? 'light' : 'dark'] }}>
                                Tracker
                            </Typography>
                        </Typography>
                    </Link>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, '& .MuiChip-root': { mr: 0 } }}>
                        {renderConnectivityIndicator()}
                        <Tooltip title="Refresh data"><span>{refreshButton}</span></Tooltip>
                    </Box>
                </Toolbar>
            </AppBar>
        );
    }

    return (
        <>
            <AppBar position="fixed" elevation={0}
                sx={{
                    width: '100%',
                    paddingTop: 'env(safe-area-inset-top, 0px)',
                    backdropFilter: 'blur(8px)',
                    backgroundColor: currentTheme === 'dark'
                        ? 'rgba(32, 32, 35, 0.82)'
                        : 'rgba(255, 255, 255, 0.9)',
                    borderBottom: '1px solid',
                    borderColor: 'divider',
                }}>
                <Toolbar variant='dense' sx={currentTheme === 'dark' ? null : { color: 'primary.main' }}>
                    <img
                        height='30'
                        src={logo}
                        alt='logo'
                    />
                    <Typography variant="h6" sx={{ ml: 1, fontWeight: 100 }}>simple</Typography>
                    <Typography variant="h6" align="left" sx={{ flexGrow: 1 }}>
                        Tracker
                    </Typography>
                    {renderConnectivityIndicator()}
                    {refreshButton}
                </Toolbar>
            </AppBar>
        </>
    );
}
