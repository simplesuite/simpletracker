/**
 * Parsing for the deep links the auth emails open in the app. This file has no
 * React Native or Expo imports so it can be tested on its own.
 */

export const RESET_PASSWORD_PATH = 'reset-password';

export const RESET_REQUESTED_KEY = 'simpletracker.passwordReset.requestedAt';

/** A reset link is only accepted this long after the user asked for one. */
export const RESET_REQUEST_WINDOW_MS = 60 * 60 * 1000;

export type AuthLink =
    | { kind: 'recovery'; accessToken: string; refreshToken: string }
    | { kind: 'recovery-code'; code: string }
    | { kind: 'error'; message: string };

function parseParams(text: string): Map<string, string> {
    const params = new Map<string, string>();
    for (const part of text.split('&')) {
        if (!part) continue;
        const index = part.indexOf('=');
        const rawKey = index === -1 ? part : part.slice(0, index);
        const rawValue = index === -1 ? '' : part.slice(index + 1);
        try {
            params.set(decodeURIComponent(rawKey), decodeURIComponent(rawValue.replace(/\+/g, ' ')));
        } catch {
            // Skip malformed pairs instead of rejecting the whole link.
        }
    }
    return params;
}

/**
 * Reads a `simpletracker://reset-password` link. Supabase puts tokens in the
 * fragment (implicit flow) or a `code` in the query string (PKCE flow), and puts
 * failures such as an expired link in either place.
 * Returns null for any URL that is not a reset-password link.
 */
export function parseAuthLink(url: string | null | undefined): AuthLink | null {
    if (!url) return null;
    const match = /^simpletracker:\/\/([^/?#]*)([^?#]*)(?:\?([^#]*))?(?:#(.*))?$/i.exec(url.trim());
    if (!match) return null;
    const [, host, path, query = '', fragment = ''] = match;
    const target = `${host}${path}`.replace(/\/+$/, '').toLowerCase();
    if (target !== RESET_PASSWORD_PATH) return null;

    const params = new Map([...parseParams(query), ...parseParams(fragment)]);

    const error = params.get('error_description') ?? params.get('error');
    if (error) return { kind: 'error', message: error };

    const accessToken = params.get('access_token');
    const refreshToken = params.get('refresh_token');
    if (params.get('type') === 'recovery' && accessToken && refreshToken) {
        return { kind: 'recovery', accessToken, refreshToken };
    }

    const code = params.get('code');
    if (code) return { kind: 'recovery-code', code };

    return null;
}

/** True when the user asked for a reset email recently enough to trust the link. */
export function isRecentResetRequest(requestedAt: string | number | null | undefined, now: number = Date.now()): boolean {
    if (requestedAt === null || requestedAt === undefined || requestedAt === '') return false;
    const time = Number(requestedAt);
    if (!Number.isFinite(time)) return false;
    return now >= time && now - time <= RESET_REQUEST_WINDOW_MS;
}
