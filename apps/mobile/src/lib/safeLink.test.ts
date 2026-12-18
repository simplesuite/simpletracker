import { describe, expect, it } from 'vitest';
import { isSafeLink } from './safeLink';

describe('isSafeLink', () => {
    it.each(['http://a.com', 'HTTPS://a.com/x?y=1', 'mailto:a@b.c', 'tel:+15551234'])('allows %s', (url) => {
        expect(isSafeLink(url)).toBe(true);
    });

    it.each(['javascript:alert(1)', 'java\tscript:alert(1)', 'intent://x#Intent;scheme=a;end', 'file:///etc/passwd', 'sms:123', 'data:text/html,hi', 'vbscript:x', '//evil.com', '', 'myapp://open'])('blocks %s', (url) => {
        expect(isSafeLink(url)).toBe(false);
    });
});
