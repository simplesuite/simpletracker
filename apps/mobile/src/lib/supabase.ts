import 'react-native-url-polyfill/auto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';

const extra = (Constants.expoConfig?.extra ?? {}) as {
    supabaseUrl?: string;
    supabaseAnonKey?: string;
};

export const PRODUCTION_URL = 'https://psdmjjcvaxejxktqwdcm.supabase.co';
export const PRODUCTION_KEY =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBzZG1qamN2YXhlanhrdHF3ZGNtIiwicm9sZSI6ImFub24iLCJpYXQiOjE2NzAzMzA0ODMsImV4cCI6MTk4NTkwNjQ4M30.7Uqw2v3Ny5FvPBRBbbvtcUxJj_ReNDjRBUn6cWlal_o';

const CONFIG_STORAGE_KEY = 'simpletracker.backend.config';
const configuredUrl = extra.supabaseUrl || PRODUCTION_URL;
const configuredKey = extra.supabaseAnonKey || PRODUCTION_KEY;

export let SUPABASE_URL = configuredUrl;
export let SUPABASE_KEY = configuredKey;

function createSupabaseClient(url: string, key: string): SupabaseClient {
    return createClient(url, key, {
        auth: {
            storage: AsyncStorage,
            autoRefreshToken: true,
            persistSession: true,
            detectSessionInUrl: false,
        },
    });
}

export let supabase = createSupabaseClient(SUPABASE_URL, SUPABASE_KEY);

/** Load a user-selected backend before core stores are imported. */
export async function initializeSupabase(): Promise<void> {
    const raw = await AsyncStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return;
    try {
        const parsed = JSON.parse(raw) as { url?: string; anonKey?: string };
        if (!parsed.url || !parsed.anonKey) return;
        // Build the client first. If the saved values are unusable, keep the
        // build-time backend and the exported URL/key must keep describing it.
        const client = createSupabaseClient(parsed.url, parsed.anonKey);
        SUPABASE_URL = parsed.url;
        SUPABASE_KEY = parsed.anonKey;
        supabase = client;
    } catch {
        // Ignore malformed local configuration and retain the build-time backend.
    }
}

/**
 * Remove the saved sign-in from this device. supabase-js keeps it under
 * `sb-<project>-auth-token`; deleting it makes sure a failed network sign-out
 * (for example while offline) cannot leave the user signed in at next launch.
 */
export async function clearStoredSession(): Promise<void> {
    try {
        const project = new URL(SUPABASE_URL).hostname.split('.')[0];
        await AsyncStorage.removeItem(`sb-${project}-auth-token`);
    } catch {
        // Nothing to remove if the URL cannot be parsed.
    }
}

/**
 * The user id of the session supabase-js has stored, even when its access token
 * has expired. Used on a cold start without a network, where getSession() cannot
 * refresh the token and reports no session although the user is still signed in.
 */
export async function readStoredUserId(): Promise<string | null> {
    try {
        const project = new URL(SUPABASE_URL).hostname.split('.')[0];
        const raw = await AsyncStorage.getItem(`sb-${project}-auth-token`);
        const id = raw ? (JSON.parse(raw) as { user?: { id?: unknown } })?.user?.id : null;
        return typeof id === 'string' && id ? id : null;
    } catch {
        return null;
    }
}

export { CONFIG_STORAGE_KEY };
