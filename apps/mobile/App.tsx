import './global.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Linking, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { createNavigationContainerRef, NavigationContainer, StackActions, DefaultTheme as NavigationLightTheme, DarkTheme as NavigationDarkTheme } from '@react-navigation/native';
import { useColorScheme } from 'nativewind';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import NetInfo from '@react-native-community/netinfo';
import { setSyncEnabled, refreshOnResume, useNoteStore, useOfflineStore, useTaskStore, useProjectStore } from '@simpletracker/core';
import { getUiTheme } from '@simpletracker/ui';
import { readStoredUserId, supabase, SUPABASE_URL } from './src/lib/supabase';
import { adoptUser, wipeUserData } from './src/lib/wipeUserData';
import { useAuthStore } from './src/store/authStore';
import { isRecentResetRequest, parseAuthLink, RESET_REQUESTED_KEY } from './src/lib/authLinks';
import { useThemeStore } from './src/store/themeStore';
import { RootStack } from './src/navigation/RootStack';
import { AuthStack } from './src/navigation/AuthStack';
import type { RootStackParamList } from './src/navigation/types';
import { SyncStatusBanner } from './src/components/ui/SyncStatusBanner';
import { cancelLocalTaskNotifications, subscribeToTaskNotificationResponses, syncLocalTaskNotifications } from './src/lib/notifications';

const navigationRef = createNavigationContainerRef<RootStackParamList>();

export default function App() {
    const { effectiveTheme, hydrated: themeHydrated } = useThemeStore();
    const { setColorScheme } = useColorScheme();
    const theme = getUiTheme(effectiveTheme);

    useEffect(() => {
        setColorScheme(effectiveTheme);
    }, [effectiveTheme, setColorScheme]);

    const navigationTheme = {
        ...(effectiveTheme === 'dark' ? NavigationDarkTheme : NavigationLightTheme),
        dark: effectiveTheme === 'dark',
        colors: {
            primary: theme.primary,
            background: theme.background,
            card: theme.surface,
            text: theme.onSurface,
            border: theme.outline,
            notification: theme.error,
        },
    };

    const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
    const tasks = useTaskStore((s) => s.tasks);
    const setSession = useAuthStore((s) => s.setSession);
    const recovering = useAuthStore((s) => s.recovering);
    const setRecovering = useAuthStore((s) => s.setRecovering);
    const lastAuthLink = useRef<string | null>(null);
    const [ready, setReady] = useState(false);
    const [navigationReady, setNavigationReady] = useState(false);
    const [pendingTaskID, setPendingTaskID] = useState<string | null>(null);

    const queueTaskNotification = useCallback((taskID: string) => {
        setPendingTaskID(taskID);
    }, []);

    const openPendingTask = useCallback(() => {
        if (!pendingTaskID || !isAuthenticated || recovering || !navigationReady || !tasks.some((task) => task.recordID === pendingTaskID)) return;
        // Already showing this task: don't stack a duplicate.
        const current = navigationRef.getCurrentRoute();
        const alreadyOpen = current?.name === 'TaskDetail' && (current.params as { id?: string } | undefined)?.id === pendingTaskID;
        if (!alreadyOpen) {
            // Push on the root stack so Back returns to the screen the user was on.
            navigationRef.dispatch(StackActions.push('TaskDetail', { id: pendingTaskID }));
        }
        setPendingTaskID(null);
    }, [isAuthenticated, navigationReady, pendingTaskID, recovering, tasks]);

    useEffect(() => {
        let cancelled = false;
        let unsubscribe: () => void = () => undefined;
        subscribeToTaskNotificationResponses(queueTaskNotification).then((remove) => {
            if (cancelled) remove();
            else unsubscribe = remove;
        });
        return () => {
            cancelled = true;
            unsubscribe();
        };
    }, [queueTaskNotification]);

    useEffect(() => {
        openPendingTask();
    }, [openPendingTask]);

    // Opens simpletracker://reset-password links from the password reset email.
    const handleAuthLink = useCallback(async (url: string | null) => {
        const link = parseAuthLink(url);
        if (!link || url === lastAuthLink.current) return;
        lastAuthLink.current = url;
        // A link that fails must stay retryable: the same URL is delivered again
        // when the user taps the email link a second time.
        const fail = (title: string, message: string) => {
            lastAuthLink.current = null;
            Alert.alert(title, message);
        };
        if (link.kind === 'error') {
            fail('Reset link problem', link.message);
            return;
        }
        // Only accept a link after this device asked for a reset, so another app
        // cannot sign the user in to someone else's account with a crafted link.
        const requestedAt = await AsyncStorage.getItem(RESET_REQUESTED_KEY);
        if (!isRecentResetRequest(requestedAt)) {
            fail(
                'Reset link not accepted',
                'Request a new password reset from the sign-in screen, then open the link in that email on this device.',
            );
            return;
        }
        // Set before the session exists so the signed-in screens never flash
        // (and never start syncing) while the link is being exchanged.
        setRecovering(true);
        try {
            const { error } = link.kind === 'recovery'
                ? await supabase.auth.setSession({ access_token: link.accessToken, refresh_token: link.refreshToken })
                : await supabase.auth.exchangeCodeForSession(link.code);
            if (error) throw error;
        } catch (error) {
            setRecovering(false);
            fail('Reset link problem', error instanceof Error ? error.message : 'Unable to open the reset link.');
            return;
        }
        await AsyncStorage.removeItem(RESET_REQUESTED_KEY);
    }, [setRecovering]);

    useEffect(() => {
        if (!ready) return;
        void Linking.getInitialURL().then(handleAuthLink);
        const subscription = Linking.addEventListener('url', ({ url }) => { void handleAuthLink(url); });
        return () => subscription.remove();
    }, [ready, handleAuthLink]);

    useEffect(() => {
        // Session changes run one at a time so a wipe always finishes before the
        // next account's sync is enabled.
        let queue: Promise<void> = Promise.resolve();
        const apply = (userId: string | null) => {
            queue = queue.then(async () => {
                if (userId) {
                    // Wipes first when this device last held another account's data.
                    await adoptUser(userId);
                    setSession(userId);
                    setSyncEnabled(true);
                } else {
                    setSyncEnabled(false);
                    setSession(null);
                    await wipeUserData();
                }
            }).catch(() => undefined);
            return queue;
        };
        supabase.auth.getSession().then(async ({ data: { session }, error }) => {
            let userId = session?.user?.id ?? null;
            // Offline with an expired access token: getSession cannot refresh it
            // and reports no session. Keep the user in with their local data; a
            // real auth failure later arrives as SIGNED_OUT.
            if (!userId && error && /Retryable/i.test(error.name)) userId = await readStoredUserId();
            await apply(userId);
            setReady(true);
        }).catch(async () => {
            await apply(await readStoredUserId());
            setReady(true);
        });
        const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
            // The initial state is resolved by getSession above, including the
            // offline case where this event carries no session.
            if (event === 'INITIAL_SESSION' && !session) return;
            void apply(session?.user?.id ?? null);
        });
        return () => subscription.unsubscribe();
    }, [setSession]);

    useEffect(() => {
        // Not while choosing a new password: the reset link's account must not
        // start loading data before the user has finished (or cancelled) recovery.
        if (isAuthenticated && !recovering) {
            useNoteStore.getState().fetchNotes();
            useNoteStore.getState().fetchArchivedNotes();
            useTaskStore.getState().fetchTasks();
            useProjectStore.getState().fetchProjects();
        }
    }, [isAuthenticated, recovering]);

    // React Native has no navigator.onLine, so without this isOnline was always
    // true on mobile. "Reachable" is null while NetInfo is still probing; only
    // an explicit false counts as offline so a slow probe doesn't block writes.
    useEffect(() => {
        // The default probe hits a Google URL, which reports LAN-only and
        // self-hosted backends (or networks that block it) as offline. Probe the
        // configured backend instead; any answer below 500 means it is reachable.
        NetInfo.configure({
            reachabilityUrl: `${SUPABASE_URL}/auth/v1/health`,
            reachabilityTest: async (response) => response.status < 500,
            reachabilityRequestTimeout: 15000,
        });
        return NetInfo.addEventListener((state) => {
            const online = state.isConnected !== false && state.isInternetReachable !== false;
            const store = useOfflineStore.getState();
            const cameBack = online && !store.isOnline;
            if (store.isOnline !== online) store.setIsOnline(online);
            // 0: a resume refresh that just failed offline must not throttle the catch-up pull.
            if (cameBack && useAuthStore.getState().isAuthenticated) void refreshOnResume(0);
        });
    }, []);

    useEffect(() => {
        if (isAuthenticated && !recovering) void syncLocalTaskNotifications(tasks);
        else void cancelLocalTaskNotifications();
    }, [isAuthenticated, recovering, tasks]);

    useEffect(() => {
        if (!isAuthenticated) return;
        const subscription = AppState.addEventListener('change', (state) => {
            if (state !== 'active') return;
            // Realtime is off: pull changes made on other devices whenever the
            // app returns to the foreground (throttled in core).
            void refreshOnResume();
            void syncLocalTaskNotifications(useTaskStore.getState().tasks);
        });
        return () => subscription.remove();
    }, [isAuthenticated]);

    // Wait for the saved theme so the first frame uses the right colors.
    if (!themeHydrated) return null;

    if (!ready) {
        return (
            <View className="flex-1 items-center justify-center" style={{ backgroundColor: theme.background }}>
                <ActivityIndicator color={theme.primary} />
                <StatusBar style={effectiveTheme === 'dark' ? 'light' : 'dark'} />
            </View>
        );
    }

    return (
        <SafeAreaProvider>
            <StatusBar style={effectiveTheme === 'dark' ? 'light' : 'dark'} />
            {isAuthenticated ? <SyncStatusBanner /> : null}
            <NavigationContainer ref={navigationRef} onReady={() => setNavigationReady(true)} theme={navigationTheme}>
                {isAuthenticated && !recovering ? (
                    <RootStack />
                ) : <AuthStack key={recovering ? 'recovery' : 'auth'} initialRouteName={recovering ? 'ResetPassword' : undefined} />}
            </NavigationContainer>
        </SafeAreaProvider>
    );
}
