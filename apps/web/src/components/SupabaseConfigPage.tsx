import React from 'react';
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import Box from "@mui/material/Box";
import { useNavigate } from "react-router-dom";
import { dialogPaperStyles, themes, useGlobalStore } from "../store/globalStore";
import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from "@mui/material/CssBaseline";
import Grid from '@mui/material/Grid';
import Dialog from "@mui/material/Dialog";
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormControl from '@mui/material/FormControl';
import FormLabel from '@mui/material/FormLabel';
import Alert from '@mui/material/Alert';
import Stack from "@mui/material/Stack";
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import IconButton from '@mui/material/IconButton';
import logo from "../logo.png";
import { checkBackendReachable, clearLocalData, validateBackendKey, validateBackendUrl } from '@simpletracker/core';
import {
    setCustomSupabaseConfig,
    resetToProductionSupabase,
    isCustomSupabaseConfig,
    isSelfHostedConfig,
    getSupabaseStorageKey,
} from "../lib/supabase";

function readSavedConfig(): { url?: string; key?: string } | null {
    try {
        const raw = localStorage.getItem('supabaseCustomConfig');
        return raw ? JSON.parse(raw) : null;
    } catch {
        // A damaged saved value must not crash this page, which is the way to fix it.
        return null;
    }
}

export default function SupabaseConfigPage() {
    const navigate = useNavigate();
    const currentTheme = useGlobalStore(s => s.themeAtom);

    const parsed = readSavedConfig();

    const [mode, setMode] = React.useState<'production' | 'custom'>(
        isCustomSupabaseConfig() ? 'custom' : 'production'
    );
    const [url, setUrl] = React.useState(parsed?.url || '');
    const [apiKey, setApiKey] = React.useState(parsed?.key || '');
    const [vapidKey, setVapidKey] = React.useState(localStorage.getItem('vapidPublicKey') || '');
    const [saved, setSaved] = React.useState(false);
    const [error, setError] = React.useState('');
    const [checking, setChecking] = React.useState(false);

    const [actTheme, setTheme] = React.useState(themes.darkTheme);
    React.useEffect(() => {
        if (currentTheme === 'dark') {
            setTheme(themes.darkTheme);
        } else if (currentTheme === 'light') {
            setTheme(themes.lightTheme);
        }
    }, [currentTheme]);

    // The app keeps one backend client for its whole run, so a change only takes
    // effect after a reload. Forget the old backend's sign-in and local copy of
    // the data first so nothing from one backend is shown under another.
    async function leaveCurrentBackend() {
        try { await clearLocalData(); } catch { /* best-effort */ }
        try { localStorage.removeItem(getSupabaseStorageKey()); } catch { /* best-effort */ }
    }

    function reloadToLogin() {
        setSaved(true);
        window.setTimeout(() => window.location.assign('/login'), 800);
    }

    async function handleSave() {
        if (checking) return;
        setError('');
        setSaved(false);

        if (mode === 'production') {
            await leaveCurrentBackend();
            resetToProductionSupabase();
            localStorage.removeItem('vapidPublicKey');
            reloadToLogin();
            return;
        }

        const urlCheck = validateBackendUrl(url);
        if (!urlCheck.valid) {
            setError(urlCheck.error);
            return;
        }
        const keyCheck = validateBackendKey(apiKey);
        if (!keyCheck.valid) {
            setError(keyCheck.error);
            return;
        }
        if (urlCheck.isHttp && window.location.protocol === 'https:') {
            setError('This page is loaded over https, so your browser will block an http backend. Use the backend\'s https address, or open this app over http on your local network.');
            return;
        }

        setChecking(true);
        try {
            const reachable = await checkBackendReachable(urlCheck.url, keyCheck.key);
            if (!reachable.ok) {
                setError(reachable.error);
                return;
            }

            await leaveCurrentBackend();
            setCustomSupabaseConfig(urlCheck.url, keyCheck.key);
            // Save VAPID public key if provided (optional — needed for push notifications)
            if (vapidKey.trim()) {
                localStorage.setItem('vapidPublicKey', vapidKey.trim());
            } else {
                localStorage.removeItem('vapidPublicKey');
            }
            reloadToLogin();
        } finally {
            setChecking(false);
        }
    }

    return (
        <ThemeProvider theme={actTheme}>
            <CssBaseline />
            <Box sx={{
                width: '100%',
                height: '100vh',
                backgroundColor: 'primary.light',
            }} />
            <Dialog open={true} slotProps={{ paper: dialogPaperStyles }}>
                <Box sx={{
                    bgcolor: 'background.paper',
                    px: 3,
                    pb: 4,
                    pt: 3,
                    maxWidth: '360px',
                }}>
                    <Grid container rowSpacing={2}>
                        <Grid size={12}>
                            <Stack direction='row' sx={{ alignItems: "center" }} spacing={1}>
                                <IconButton
                                    aria-label="back to login"
                                    onClick={() => navigate('/login')}
                                    size="small"
                                >
                                    <ArrowBackIcon />
                                </IconButton>
                                <img
                                    height='36'
                                    src={logo}
                                    srcSet={`${logo}?w=164&h=164&fit=crop&auto=format&dpr=2 2x`}
                                    alt='logo'
                                    loading="lazy"
                                />
                                <Typography variant="h6">
                                    Backend Configuration
                                </Typography>
                            </Stack>
                        </Grid>

                        <Grid size={12}>
                            <Typography variant='body2' color='textSecondary'>
                                Choose the production backend or connect to your own Supabase instance.
                            </Typography>
                        </Grid>

                        {isSelfHostedConfig() && (
                            <Grid size={12}>
                                <Alert severity="info" variant="outlined">
                                    This instance has a pre-configured backend set by the host. You can still override it per-browser below.
                                </Alert>
                            </Grid>
                        )}

                        <Grid size={12}>
                            <FormControl>
                                <FormLabel id="backend-selection-label">Backend</FormLabel>
                                <RadioGroup
                                    aria-labelledby="backend-selection-label"
                                    value={mode}
                                    onChange={(e) => {
                                        setMode(e.target.value as 'production' | 'custom');
                                        setSaved(false);
                                        setError('');
                                    }}
                                >
                                    <FormControlLabel
                                        value="production"
                                        control={<Radio />}
                                        label="Production (default)"
                                    />
                                    <FormControlLabel
                                        value="custom"
                                        control={<Radio />}
                                        label="Custom Supabase instance"
                                    />
                                </RadioGroup>
                            </FormControl>
                        </Grid>

                        {mode === 'custom' && (
                            <>
                                <Grid size={12}>
                                    <TextField
                                        fullWidth
                                        label="Supabase URL"
                                        placeholder="https://your-project.supabase.co"
                                        value={url}
                                        onChange={(e) => { setUrl(e.target.value); setSaved(false); }}
                                    />
                                </Grid>
                                <Grid size={12}>
                                    <TextField
                                        fullWidth
                                        label="Supabase Anon Key"
                                        placeholder="your-anon-key-here"
                                        value={apiKey}
                                        onChange={(e) => { setApiKey(e.target.value); setSaved(false); }}
                                        multiline
                                        maxRows={3}
                                    />
                                </Grid>
                                <Grid size={12}>
                                    <TextField
                                        fullWidth
                                        label="VAPID Public Key (optional)"
                                        placeholder="BPe7K...base64url-encoded..."
                                        helperText="Required for push notifications. Found in your server's .env file."
                                        value={vapidKey}
                                        onChange={(e) => { setVapidKey(e.target.value); setSaved(false); }}
                                        multiline
                                        maxRows={2}
                                    />
                                </Grid>
                            </>
                        )}

                        {error && (
                            <Grid size={12}>
                                <Alert severity="error">{error}</Alert>
                            </Grid>
                        )}

                        {saved && (
                            <Grid size={12}>
                                <Alert severity="success">
                                    Configuration saved. Reloading the app…
                                </Alert>
                            </Grid>
                        )}

                        <Grid size={12}>
                            <Button
                                fullWidth
                                variant='contained'
                                onClick={handleSave}
                                disabled={checking || saved}
                                sx={{ mt: 1 }}
                            >
                                {checking ? 'Checking backend…' : 'Save Configuration'}
                            </Button>
                        </Grid>

                        <Grid size={12}>
                            <Button
                                fullWidth
                                size='small'
                                onClick={() => navigate('/login')}
                            >
                                Back to Login
                            </Button>
                        </Grid>
                    </Grid>
                </Box>
            </Dialog>
        </ThemeProvider>
    );
}
