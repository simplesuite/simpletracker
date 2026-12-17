import { createClient, SupabaseClient } from "@supabase/supabase-js";

declare global {
    interface Window {
        __SUPABASE_CONFIG__?: { url: string; key: string };
    }
}

const PRODUCTION_URL = "https://psdmjjcvaxejxktqwdcm.supabase.co";
const PRODUCTION_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBzZG1qamN2YXhlanhrdHF3ZGNtIiwicm9sZSI6ImFub24iLCJpYXQiOjE2NzAzMzA0ODMsImV4cCI6MTk4NTkwNjQ4M30.7Uqw2v3Ny5FvPBRBbbvtcUxJj_ReNDjRBUn6cWlal_o";

/**
 * Config resolution priority:
 * 1. window.__SUPABASE_CONFIG__ (set via public/config.js for self-hosted deployments)
 * 2. localStorage 'supabaseCustomConfig' (per-user runtime override)
 * 3. VITE_SUPABASE_URL / VITE_SUPABASE_KEY env vars (build-time)
 * 4. Hardcoded production defaults
 */
function getSupabaseConfig(): { url: string; key: string } {
    // 1. Self-hosted global config (config.js loaded before the app bundle)
    if (window.__SUPABASE_CONFIG__?.url && window.__SUPABASE_CONFIG__?.key) {
        return { url: window.__SUPABASE_CONFIG__.url, key: window.__SUPABASE_CONFIG__.key };
    }

    // 2. Per-user localStorage override
    const customConfig = localStorage.getItem('supabaseCustomConfig');
    if (customConfig) {
        try {
            const parsed = JSON.parse(customConfig);
            if (parsed.url && parsed.key) {
                return { url: parsed.url, key: parsed.key };
            }
        } catch {
            // Fall through to defaults
        }
    }

    // 3. Build-time env vars, 4. Production defaults
    return {
        url: import.meta.env.VITE_SUPABASE_URL || PRODUCTION_URL,
        key: import.meta.env.VITE_SUPABASE_KEY || PRODUCTION_KEY,
    };
}

const config = getSupabaseConfig();

let SUPABASE_URL = config.url;
let SUPABASE_KEY = config.key;

function buildClient(url: string, key: string): SupabaseClient {
    return createClient(url, key, {
        db: { schema: 'public' },
        auth: {
            autoRefreshToken: true,
            persistSession: true,
            detectSessionInUrl: true,
        },
    });
}

let supabase: SupabaseClient;
try {
    supabase = buildClient(SUPABASE_URL, SUPABASE_KEY);
} catch {
    // A saved backend that cannot be used must not leave the whole app unusable
    // (a blank page with no way to reach the settings screen). Drop it and fall
    // back to the default backend.
    localStorage.removeItem('supabaseCustomConfig');
    const fallback = getSupabaseConfig();
    SUPABASE_URL = fallback.url;
    SUPABASE_KEY = fallback.key;
    supabase = buildClient(SUPABASE_URL, SUPABASE_KEY);
}

/**
 * Save a custom backend. Stored in localStorage so it persists across reloads.
 * The running client is NOT replaced: the stores in @simpletracker/core hold the
 * client that was passed to them at startup, so swapping only this one would
 * leave the app talking to two backends. Callers must reload the page afterwards.
 */
export function setCustomSupabaseConfig(url: string, key: string) {
    localStorage.setItem('supabaseCustomConfig', JSON.stringify({ url, key }));
}

/**
 * Forget the custom backend so the production (or self-hosted) one is used.
 * Callers must reload the page afterwards, as with setCustomSupabaseConfig.
 */
export function resetToProductionSupabase() {
    localStorage.removeItem('supabaseCustomConfig');
}

/**
 * Returns true if a custom (non-production) Supabase config is active via localStorage.
 */
export function isCustomSupabaseConfig(): boolean {
    return localStorage.getItem('supabaseCustomConfig') !== null;
}

/**
 * Returns true if a self-hosted global config is set via config.js.
 */
export function isSelfHostedConfig(): boolean {
    return !!(window.__SUPABASE_CONFIG__?.url && window.__SUPABASE_CONFIG__?.key);
}

/**
 * Returns the localStorage key that the Supabase client uses to store the auth token.
 * Mirrors the logic in @supabase/supabase-js SupabaseClient constructor:
 *   `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`
 */
export function getSupabaseStorageKey(): string {
    const url = new URL(SUPABASE_URL);
    return `sb-${url.hostname.split(".")[0]}-auth-token`;
}

/**
 * Checks whether a Supabase auth token exists in localStorage
 * for the currently configured Supabase URL.
 */
export function hasSupabaseSession(): boolean {
    return localStorage.getItem(getSupabaseStorageKey()) !== null;
}

export { supabase, SUPABASE_URL, SUPABASE_KEY };
