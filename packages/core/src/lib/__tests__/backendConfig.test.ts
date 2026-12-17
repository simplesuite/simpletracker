import { describe, expect, it, vi } from 'vitest';
import { checkBackendReachable, isLocalNetworkHost, validateBackendKey, validateBackendUrl } from '../backendConfig';

function jwt(payload: Record<string, unknown>): string {
    const encode = (value: unknown) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.signature`;
}

describe('isLocalNetworkHost', () => {
    it.each([
        'localhost', 'app.localhost', '127.0.0.1', '10.0.0.5', '172.16.0.1', '172.31.255.255', '192.168.1.20',
        '169.254.1.1', '100.64.0.1', '100.127.255.255', 'nas.local', 'router.lan', 'box.home.arpa', 'nas', 'homeserver',
        '[::1]', '::1', 'fd12:3456:789a::1', 'fe80::1',
    ])('treats %s as local', (host) => {
        expect(isLocalNetworkHost(host)).toBe(true);
    });

    it.each([
        'example.com', 'supabase.example.org', '8.8.8.8', '172.32.0.1', '172.15.0.1', '192.169.0.1', '100.63.0.1', '100.128.0.1',
        '11.0.0.1', '2001:db8::1', '',
    ])('treats %s as public', (host) => {
        expect(isLocalNetworkHost(host)).toBe(false);
    });
});

describe('validateBackendUrl', () => {
    it('accepts an https address and strips trailing slashes and spaces', () => {
        expect(validateBackendUrl('  https://supabase.example.com//  ')).toEqual({
            valid: true, url: 'https://supabase.example.com', hostname: 'supabase.example.com', isHttp: false, isLocalNetwork: false,
        });
    });

    it('keeps a port and a path prefix', () => {
        const result = validateBackendUrl('https://example.com:8443/supabase/');
        expect(result).toMatchObject({ valid: true, url: 'https://example.com:8443/supabase' });
    });

    it('accepts plain http on the local network', () => {
        expect(validateBackendUrl('http://192.168.1.50:8000')).toMatchObject({ valid: true, url: 'http://192.168.1.50:8000', isHttp: true, isLocalNetwork: true });
        expect(validateBackendUrl('http://localhost:8000')).toMatchObject({ valid: true, isHttp: true });
        expect(validateBackendUrl('http://homeserver.local:8000')).toMatchObject({ valid: true });
    });

    it('rejects plain http on the public internet', () => {
        const result = validateBackendUrl('http://example.com');
        expect(result.valid).toBe(false);
        expect((result as { error: string }).error).toMatch(/https/);
    });

    it.each([
        ['empty', ''],
        ['not a URL', 'not a url'],
        ['another scheme', 'ftp://example.com'],
        ['javascript scheme', 'javascript:alert(1)'],
        ['file scheme', 'file:///etc/passwd'],
        ['embedded credentials', 'https://user:pass@example.com'],
        ['a query string', 'https://example.com?x=1'],
        ['a fragment', 'https://example.com/#frag'],
        ['no host', 'https://'],
    ])('rejects %s', (_name, input) => {
        expect(validateBackendUrl(input).valid).toBe(false);
    });

    it('rejects null and undefined without throwing', () => {
        expect(validateBackendUrl(null as never).valid).toBe(false);
        expect(validateBackendUrl(undefined as never).valid).toBe(false);
    });
});

describe('validateBackendKey', () => {
    it('accepts an anon JWT', () => {
        const key = jwt({ role: 'anon', iss: 'supabase' });
        expect(validateBackendKey(` ${key} `)).toEqual({ valid: true, key });
    });

    it('accepts a publishable key', () => {
        expect(validateBackendKey('sb_publishable_abc123')).toEqual({ valid: true, key: 'sb_publishable_abc123' });
    });

    it('refuses a service_role key with a clear message', () => {
        const result = validateBackendKey(jwt({ role: 'service_role' }));
        expect(result.valid).toBe(false);
        expect((result as { error: string }).error).toMatch(/service_role/);
    });

    it('refuses a secret key', () => {
        expect(validateBackendKey('sb_secret_abc').valid).toBe(false);
    });

    it.each(['', 'short', 'sb_publishable_', 'a.b.c', `${jwt({ role: 'authenticated' })}`, 'x.y'])('rejects %p', (input) => {
        expect(validateBackendKey(input).valid).toBe(false);
    });
});

describe('checkBackendReachable', () => {
    const response = (status: number) => ({ ok: status >= 200 && status < 300, status }) as Response;

    it('succeeds when the health endpoint answers 200, sending the key', async () => {
        const fetchImpl = vi.fn().mockResolvedValue(response(200));
        expect(await checkBackendReachable('https://example.com', 'KEY', { fetchImpl })).toEqual({ ok: true });
        expect(fetchImpl).toHaveBeenCalledWith('https://example.com/auth/v1/health', expect.objectContaining({ headers: { apikey: 'KEY' } }));
    });

    it('explains a rejected key', async () => {
        const fetchImpl = vi.fn().mockResolvedValue(response(401));
        const result = await checkBackendReachable('https://example.com', 'KEY', { fetchImpl });
        expect(result).toMatchObject({ ok: false });
        expect((result as { error: string }).error).toMatch(/key/);
    });

    it('explains a server that is not a Supabase backend', async () => {
        const fetchImpl = vi.fn().mockResolvedValue(response(404));
        expect((await checkBackendReachable('https://example.com', 'KEY', { fetchImpl })) as { error: string }).toMatchObject({ ok: false });
    });

    it('reports other HTTP errors with the status', async () => {
        const fetchImpl = vi.fn().mockResolvedValue(response(502));
        expect(((await checkBackendReachable('https://example.com', 'KEY', { fetchImpl })) as { error: string }).error).toMatch(/502/);
    });

    it('reports a network failure', async () => {
        const fetchImpl = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
        expect(((await checkBackendReachable('https://example.com', 'KEY', { fetchImpl })) as { error: string }).error).toMatch(/Could not reach/);
    });

    it('times out a backend that never answers', async () => {
        const fetchImpl = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        }));
        const result = await checkBackendReachable('https://example.com', 'KEY', { fetchImpl: fetchImpl as never, timeoutMs: 20 });
        expect((result as { error: string }).error).toMatch(/in time/);
    });
});
