import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { Button, Card, Dialog, Text, TextField, getUiTheme } from '@simpletracker/ui';
import { checkBackendReachable, validateBackendKey, validateBackendUrl } from '@simpletracker/core';
import { PRODUCTION_URL, supabase, SUPABASE_URL } from '../lib/supabase';
import { resetBackendConfig, saveBackendConfig } from '../lib/backendConfig';
import { useAuthStore } from '../store/authStore';
import { useThemeStore } from '../store/themeStore';

export function SignInScreen({ navigation }: { navigation: any }) {
    const { effectiveTheme } = useThemeStore();
    const theme = getUiTheme(effectiveTheme);
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState<string | null>(null);
    // Backend dialog errors are kept apart from the sign-in error on the card.
    const [backendError, setBackendError] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [backendDialogOpen, setBackendDialogOpen] = useState(false);
    const [backendUrl, setBackendUrl] = useState('');
    const [backendKey, setBackendKey] = useState('');
    const [backendSaving, setBackendSaving] = useState(false);
    const [usingCustomBackend, setUsingCustomBackend] = useState(SUPABASE_URL !== PRODUCTION_URL);
    // The running client keeps its old backend until the app restarts, so after a
    // change sign-in is disabled instead of sending credentials to the wrong server.
    const restartRequired = useAuthStore((s) => s.backendRestartRequired);
    const setRestartRequired = useAuthStore((s) => s.setBackendRestartRequired);

    const signIn = async () => {
        if (restartRequired) return;
        setLoading(true);
        setError(null);
        try {
            const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
            if (signInError) setError(signInError.message);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Unable to sign in. Check your connection and try again.');
        } finally {
            setLoading(false);
        }
    };

    const openBackendSettings = () => {
        setBackendUrl(usingCustomBackend ? SUPABASE_URL : '');
        setBackendKey('');
        setBackendError(null);
        setBackendDialogOpen(true);
    };

    const closeBackendDialog = () => {
        setBackendDialogOpen(false);
        setBackendError(null);
        setBackendKey('');
    };

    const saveBackend = async () => {
        const urlCheck = validateBackendUrl(backendUrl);
        if (!urlCheck.valid) {
            setBackendError(urlCheck.error);
            return;
        }
        const keyCheck = validateBackendKey(backendKey);
        if (!keyCheck.valid) {
            setBackendError(keyCheck.error);
            return;
        }
        setBackendSaving(true);
        setBackendError(null);
        try {
            const reachable = await checkBackendReachable(urlCheck.url, keyCheck.key);
            if (!reachable.ok) {
                setBackendError(urlCheck.isHttp
                    ? `${reachable.error} Android and iOS may also block plain http addresses; use an https address if the server is correct.`
                    : reachable.error);
                return;
            }
            await saveBackendConfig({ url: urlCheck.url, anonKey: keyCheck.key });
            setUsingCustomBackend(true);
            setRestartRequired(true);
            setBackendDialogOpen(false);
            setBackendKey('');
        } catch {
            setBackendError('Unable to save the backend configuration.');
        } finally {
            setBackendSaving(false);
        }
    };


    const resetBackend = () => {
        Alert.alert('Use production backend?', 'This removes the custom backend setting and applies production on the next app launch.', [
            { text: 'Cancel', style: 'cancel' },
            {
                text: 'Use production', style: 'destructive', onPress: async () => {
                    try {
                        await resetBackendConfig();
                        setUsingCustomBackend(false);
                        setRestartRequired(true);
                        setBackendDialogOpen(false);
                    } catch {
                        setBackendError('Unable to restore the production backend.');
                    }
                }
            },
        ]);
    };

    return (
        <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            className="flex-1"
            style={{ backgroundColor: theme.background }}
        >
            <ScrollView
                className="flex-1"
                contentContainerClassName="grow justify-center px-4"
                keyboardShouldPersistTaps="handled"
            >
                <View className="mb-5 items-center gap-1">
                    <Text variant="headline">simpleTracker</Text>
                    <Text variant="body" style={{ color: theme.onSurfaceVariant }}>
                        A calmer way to keep track of what matters.
                    </Text>
                </View>

                <Card className="rounded-3xl p-5">
                    <Text variant="titleLarge" className="mb-1">Welcome back</Text>
                    <Text variant="body" className="mb-5" style={{ color: theme.onSurfaceVariant }}>
                        Sign in to continue to your workspace.
                    </Text>

                    {error ? <Text variant="bodySmall" className="mb-3" style={{ color: theme.error }}>{error}</Text> : null}
                    {restartRequired ? <Text variant="bodySmall" className="mb-3" style={{ color: theme.primary }}>Backend changed. Close and reopen the app to apply it. Sign in is disabled until then.</Text> : null}

                    <TextField
                        label="Email"
                        value={email}
                        onChangeText={setEmail}
                        autoCapitalize="none"
                        keyboardType="email-address"
                        autoComplete="email"
                        autoCorrect={false}
                        className="mb-3"
                    />
                    <TextField
                        label="Password"
                        value={password}
                        onChangeText={setPassword}
                        secureTextEntry
                        autoComplete="password"
                        className="mb-3"
                    />
                    <Button onPress={signIn} loading={loading} disabled={loading || restartRequired} className="mt-1">
                        Sign in
                    </Button>

                    <Button variant="text" compact onPress={() => navigation.navigate('ForgotPassword')} disabled={restartRequired} className="self-center mt-2">
                        Forgot password?
                    </Button>
                    <Text variant="body" className="mt-3 text-center">
                        New to simpleTracker?{' '}
                        <Text className="font-bold" style={{ color: theme.primary }} onPress={() => { if (!restartRequired) navigation.navigate('SignUp'); }}>
                            Create an account
                        </Text>
                    </Text>
                </Card>

                <View className="mt-4 items-center gap-1">
                    <Text variant="bodySmall" style={{ color: theme.onSurfaceVariant }}>
                        {usingCustomBackend ? 'Custom backend configured' : 'Production backend (default)'}
                    </Text>
                    <Button variant="text" compact onPress={openBackendSettings}>
                        Backend settings
                    </Button>
                </View>
            </ScrollView>

            <Dialog
                visible={backendDialogOpen}
                onDismiss={closeBackendDialog}
                title="Backend settings"
                actions={<>
                    <Button variant="text" compact onPress={resetBackend}>Use production</Button>
                    <Button variant="text" compact onPress={closeBackendDialog}>Cancel</Button>
                    <Button compact loading={backendSaving} onPress={saveBackend}>Save</Button>
                </>}
            >
                <Text variant="bodySmall" className="mb-3" style={{ color: theme.onSurfaceVariant }}>
                    Production is used by default. Configure a self-hosted backend only if needed. Changes apply after closing and reopening the app.
                </Text>
                {backendError ? <Text variant="bodySmall" className="mb-3" style={{ color: theme.error }}>{backendError}</Text> : null}
                <TextField
                    label="Self-hosted Supabase URL"
                    placeholder="https://your-server.example.com"
                    value={backendUrl}
                    onChangeText={setBackendUrl}
                    autoCapitalize="none"
                    keyboardType="url"
                    className="mb-3"
                />
                <TextField
                    label="Self-hosted anon key"
                    value={backendKey}
                    onChangeText={setBackendKey}
                    autoCapitalize="none"
                    secureTextEntry
                    helperText="Use the public anon key from your self-hosted Supabase deployment."
                />
            </Dialog>
        </KeyboardAvoidingView>
    );
}
