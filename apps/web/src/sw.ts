/// <reference lib="webworker" />

import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { clientsClaim } from 'workbox-core';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { NetworkFirst } from 'workbox-strategies';
import { safeNotificationUrl } from './lib/notificationUrl';

declare let self: ServiceWorkerGlobalScope;

// =============================================================================
// Workbox Precaching
// =============================================================================

// The __WB_MANIFEST placeholder is replaced by vite-plugin-pwa at build time
// with the list of assets to precache.
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// Navigation fallback: serve index.html for navigation requests
// (prevents black screen on Android standalone PWA after update reload)
const navigationRoute = new NavigationRoute(
    new NetworkFirst({
        cacheName: 'navigations',
        // Fall back to the cached shell when the network is slow or flaky
        networkTimeoutSeconds: 3,
    }),
    {
        denylist: [/^\/api/, /\.[a-z]+$/i],
    }
);
registerRoute(navigationRoute);

// Allow the app to trigger skipWaiting via postMessage
self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
});

// Claim clients immediately after activation so the new SW controls existing tabs
clientsClaim();

// =============================================================================
// Push Notification Handler
// =============================================================================

/**
 * Payload shape sent by the notification worker:
 * {
 *   title: string;
 *   body: string;
 *   icon?: string;
 *   tag?: string;
 *   data?: { url?: string };
 * }
 */
interface PushPayload {
    title: string;
    body: string;
    icon?: string;
    tag?: string;
    data?: { url?: string };
}

self.addEventListener('push', (event: PushEvent) => {
    if (!event.data) return;

    let payload: PushPayload;
    try {
        payload = event.data.json() as PushPayload;
    } catch {
        // If it's not JSON, treat the text as the body
        payload = {
            title: 'simpleTracker',
            body: event.data.text(),
        };
    }

    const { title, body, icon, tag, data } = payload;

    const options: NotificationOptions = {
        body,
        icon: icon || '/android-chrome-192x192.png',
        tag: tag || 'simpletracker-push',
        data: data || {},
    };

    // waitUntil ensures the SW stays alive until the notification is shown
    event.waitUntil(self.registration.showNotification(title, options));
});

// =============================================================================
// Notification Click Handler
// =============================================================================

self.addEventListener('notificationclick', (event: NotificationEvent) => {
    event.notification.close();

    // Only same-origin URLs from the payload are honoured; anything else opens the app root
    const rawUrl = (event.notification.data as { url?: string } | null)?.url;
    const targetUrl = safeNotificationUrl(rawUrl, self.location.origin);

    event.waitUntil(
        self.clients
            .matchAll({ type: 'window', includeUncontrolled: true })
            .then(async (windowClients) => {
                // Focus an existing tab if one is open
                for (const client of windowClients) {
                    if (client.url.startsWith(self.location.origin) && 'focus' in client) {
                        try {
                            await client.focus();
                            if (targetUrl !== '/') {
                                await client.navigate(targetUrl);
                            }
                            return;
                        } catch (err) {
                            console.warn('[sw] Failed to focus/navigate client:', err);
                        }
                    }
                }
                // Otherwise open a new window
                await self.clients.openWindow(targetUrl);
            })
            .catch((err) => {
                console.warn('[sw] notificationclick failed:', err);
            })
    );
});

// =============================================================================
// Push Subscription Change
// =============================================================================

// The browser may rotate the subscription (expiry, key change). Re-subscribe
// with the same applicationServerKey so the browser keeps a valid subscription.
// TODO: the service worker has no access to the Supabase session (it lives in
// page localStorage), so it cannot update the push_subscriptions row itself.
// It notifies open pages instead; the page must call subscribeToPush() on
// PUSH_SUBSCRIPTION_CHANGED (not wired up yet). Until then the stored row is
// refreshed the next time the user toggles notifications.
self.addEventListener('pushsubscriptionchange', ((event: Event) => {
    const e = event as Event & {
        oldSubscription?: PushSubscription | null;
        waitUntil(p: Promise<unknown>): void;
    };
    e.waitUntil(
        (async () => {
            const key = e.oldSubscription?.options?.applicationServerKey;
            if (!key) return;
            const subscription = await self.registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: key,
            });
            const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
            for (const client of windowClients) {
                client.postMessage({ type: 'PUSH_SUBSCRIPTION_CHANGED', endpoint: subscription.endpoint });
            }
        })().catch((err) => {
            console.warn('[sw] pushsubscriptionchange re-subscribe failed:', err);
        })
    );
}) as EventListener);
