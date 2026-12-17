/**
 * Resolve a URL from a push payload against the app origin.
 * Returns a same-origin path (path + search + hash) or '/' for anything else
 * (other origins, non-http schemes, protocol-relative URLs, garbage).
 */
export function safeNotificationUrl(raw: unknown, origin: string): string {
    if (typeof raw !== 'string' || raw.trim() === '') return '/';
    try {
        const base = new URL(origin);
        const resolved = new URL(raw.trim(), base);
        if (resolved.protocol !== base.protocol || resolved.origin !== base.origin) return '/';
        return resolved.pathname + resolved.search + resolved.hash;
    } catch {
        return '/';
    }
}
