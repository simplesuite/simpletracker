import { describe, expect, it } from 'vitest';
import { isRecentResetRequest, parseAuthLink, RESET_REQUEST_WINDOW_MS } from './authLinks';

describe('parseAuthLink', () => {
    it('reads recovery tokens from the fragment', () => {
        expect(parseAuthLink('simpletracker://reset-password#access_token=a.b.c&refresh_token=r1&expires_in=3600&token_type=bearer&type=recovery'))
            .toEqual({ kind: 'recovery', accessToken: 'a.b.c', refreshToken: 'r1' });
    });

    it('accepts a trailing slash after the path', () => {
        expect(parseAuthLink('simpletracker://reset-password/#access_token=a&refresh_token=b&type=recovery'))
            .toEqual({ kind: 'recovery', accessToken: 'a', refreshToken: 'b' });
    });

    it('reads a PKCE code from the query string', () => {
        expect(parseAuthLink('simpletracker://reset-password?code=abc123')).toEqual({ kind: 'recovery-code', code: 'abc123' });
    });

    it('reports an expired link', () => {
        expect(parseAuthLink('simpletracker://reset-password#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'))
            .toEqual({ kind: 'error', message: 'Email link is invalid or has expired' });
    });

    it('decodes percent-encoded values', () => {
        expect(parseAuthLink('simpletracker://reset-password#error_description=Link%20is%20no%20longer%20valid'))
            .toEqual({ kind: 'error', message: 'Link is no longer valid' });
    });

    it.each([
        ['another path', 'simpletracker://other#access_token=a&refresh_token=b&type=recovery'],
        ['a missing refresh token', 'simpletracker://reset-password#access_token=a&type=recovery'],
        ['a signup link', 'simpletracker://reset-password#access_token=a&refresh_token=b&type=signup'],
        ['another scheme', 'https://evil.example/reset-password#access_token=a&refresh_token=b&type=recovery'],
        ['a link with no parameters', 'simpletracker://reset-password'],
        ['an empty string', ''],
    ])('ignores %s', (_name, url) => {
        expect(parseAuthLink(url)).toBeNull();
    });

    it('ignores null and undefined', () => {
        expect(parseAuthLink(null)).toBeNull();
        expect(parseAuthLink(undefined)).toBeNull();
    });

    it('survives malformed percent-encoding', () => {
        expect(parseAuthLink('simpletracker://reset-password#access_token=%E0%A4%A&refresh_token=b&type=recovery')).toBeNull();
    });
});

describe('isRecentResetRequest', () => {
    const now = 1_700_000_000_000;

    it('accepts a request made a moment ago, as a number or a string', () => {
        expect(isRecentResetRequest(now - 1000, now)).toBe(true);
        expect(isRecentResetRequest(String(now - 1000), now)).toBe(true);
    });

    it('accepts the edge of the window and rejects anything older', () => {
        expect(isRecentResetRequest(now - RESET_REQUEST_WINDOW_MS, now)).toBe(true);
        expect(isRecentResetRequest(now - RESET_REQUEST_WINDOW_MS - 1, now)).toBe(false);
    });

    it('rejects a request time in the future, missing values and garbage', () => {
        expect(isRecentResetRequest(now + 5000, now)).toBe(false);
        expect(isRecentResetRequest(null, now)).toBe(false);
        expect(isRecentResetRequest(undefined, now)).toBe(false);
        expect(isRecentResetRequest('', now)).toBe(false);
        expect(isRecentResetRequest('abc', now)).toBe(false);
    });
});
