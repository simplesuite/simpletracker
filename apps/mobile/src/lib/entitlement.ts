import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useOfflineStore } from '@simpletracker/core';
import * as WebBrowser from 'expo-web-browser';
import { supabase, SUPABASE_URL } from './supabase';
import { useAuthStore } from '../store/authStore';
import { validateStripeUrl, STRIPE_CHECKOUT_HOST, STRIPE_PORTAL_HOST } from './stripeUrl';

const PRODUCTION_URL = 'https://psdmjjcvaxejxktqwdcm.supabase.co';

export type SubscriptionState = 'free' | 'active' | 'trialing' | 'canceling';

export interface Entitlement {
    plan: string | null;
    status: string | null;
    current_period_end: string | null;
    cancel_at_period_end: boolean | null;
}

export function isSelfHosted(): boolean {
    return SUPABASE_URL !== PRODUCTION_URL;
}

export function getSubscriptionState(entitlement: Entitlement | null): SubscriptionState {
    if (!entitlement || entitlement.plan !== 'pro' || !['active', 'trialing'].includes(entitlement.status ?? '')) return 'free';
    return entitlement.cancel_at_period_end ? 'canceling' : entitlement.status as 'active' | 'trialing';
}

const selfHostedEntitlement: Entitlement = {
    plan: 'pro',
    status: 'active',
    current_period_end: null,
    cancel_at_period_end: false,
};

const CACHE_PREFIX = 'simpletracker.entitlement.';
const memoryCache = new Map<string, Entitlement | null>();

/** Last entitlement this device saw for the user: memory first, then storage. */
async function readCachedEntitlement(userId: string): Promise<Entitlement | null | undefined> {
    if (memoryCache.has(userId)) return memoryCache.get(userId);
    try {
        const raw = await AsyncStorage.getItem(CACHE_PREFIX + userId);
        if (raw) {
            const value = JSON.parse(raw) as Entitlement | null;
            memoryCache.set(userId, value);
            return value;
        }
    } catch {
        // No usable cache.
    }
    return undefined;
}

function writeCachedEntitlement(userId: string, value: Entitlement | null): void {
    memoryCache.set(userId, value);
    AsyncStorage.setItem(CACHE_PREFIX + userId, JSON.stringify(value)).catch(() => undefined);
}

export function useEntitlement() {
    const selfHosted = isSelfHosted();
    const userId = useAuthStore((s) => s.userId);
    const isOnline = useOfflineStore((s) => s.isOnline);
    const [entitlement, setEntitlement] = useState<Entitlement | null>(selfHosted ? selfHostedEntitlement : null);
    // True until the plan is known from the server or the cache. A failed query
    // must not read as "Free": a Pro user offline would be sent to checkout.
    const [known, setKnown] = useState(selfHosted);
    const [loading, setLoading] = useState(!selfHosted);
    const [error, setError] = useState<string | null>(null);
    const requestRef = useRef(0);

    const refresh = useCallback(async () => {
        if (selfHosted) {
            setEntitlement(selfHostedEntitlement);
            setKnown(true);
            setLoading(false);
            return;
        }
        if (!userId) return;
        const request = ++requestRef.current;
        setLoading(true);
        setError(null);
        const cached = await readCachedEntitlement(userId);
        if (request === requestRef.current && cached !== undefined) {
            setEntitlement(cached);
            setKnown(true);
        }
        try {
            const { data, error: queryError } = await supabase
                .from('user_entitlements')
                .select('plan, status, current_period_end, cancel_at_period_end')
                .eq('app_key', 'simpletracker')
                .maybeSingle();
            if (request !== requestRef.current) return;
            if (queryError) {
                // Keep the last known plan; only surface the error.
                setError(queryError.message);
            } else {
                const value = (data as Entitlement | null) ?? null;
                writeCachedEntitlement(userId, value);
                setEntitlement(value);
                setKnown(true);
            }
        } catch (err) {
            if (request === requestRef.current) setError(err instanceof Error ? err.message : 'Unable to check your plan.');
        } finally {
            if (request === requestRef.current) setLoading(false);
        }
    }, [selfHosted, userId]);

    // Runs on mount, for a new user, and again when connectivity returns, so an
    // error from an offline start clears itself.
    useEffect(() => {
        if (!isOnline && known) return;
        void refresh();
    }, [refresh, isOnline]);

    return {
        entitlement,
        subscriptionState: getSubscriptionState(entitlement),
        /** The plan could not be determined (no answer yet and nothing cached). */
        unknown: !known,
        loading,
        error,
        refresh,
    };
}

async function openCheckoutFunction(functionName: string, allowedHost: string): Promise<void> {
    const { data, error } = await supabase.functions.invoke(functionName, {
        body: { appKey: 'simpletracker', plan: 'pro' },
    });
    if (error) throw new Error(error.message || 'Unable to contact the billing service.');
    await WebBrowser.openBrowserAsync(validateStripeUrl(data?.url, allowedHost));
}

export function redirectToCheckout(): Promise<void> {
    return openCheckoutFunction('create-checkout-session', STRIPE_CHECKOUT_HOST);
}

export function redirectToBillingPortal(): Promise<void> {
    return openCheckoutFunction('create-billing-portal-session', STRIPE_PORTAL_HOST);
}
