import { describe, it, expect } from 'vitest';
import { safeNotificationUrl } from './notificationUrl';

const ORIGIN = 'https://app.example.com';

describe('safeNotificationUrl', () => {
    it('keeps relative paths', () => {
        expect(safeNotificationUrl('/tasks/1?x=2#h', ORIGIN)).toBe('/tasks/1?x=2#h');
        expect(safeNotificationUrl('tasks', ORIGIN)).toBe('/tasks');
    });
    it('accepts same-origin absolute URLs and returns the path', () => {
        expect(safeNotificationUrl('https://app.example.com/a?b=1', ORIGIN)).toBe('/a?b=1');
    });
    it('rejects other origins', () => {
        expect(safeNotificationUrl('https://evil.com/a', ORIGIN)).toBe('/');
        expect(safeNotificationUrl('http://app.example.com/a', ORIGIN)).toBe('/');
        expect(safeNotificationUrl('https://app.example.com.evil.com/', ORIGIN)).toBe('/');
    });
    it('rejects javascript: and data: schemes', () => {
        expect(safeNotificationUrl('javascript:alert(1)', ORIGIN)).toBe('/');
        expect(safeNotificationUrl('data:text/html,hi', ORIGIN)).toBe('/');
    });
    it('rejects protocol-relative URLs', () => {
        expect(safeNotificationUrl('//evil.com', ORIGIN)).toBe('/');
        expect(safeNotificationUrl('//evil.com/x', ORIGIN)).toBe('/');
    });
    it('returns / for garbage and non-strings', () => {
        expect(safeNotificationUrl('http://', ORIGIN)).toBe('/');
        expect(safeNotificationUrl('', ORIGIN)).toBe('/');
        expect(safeNotificationUrl(undefined, ORIGIN)).toBe('/');
        expect(safeNotificationUrl(42, ORIGIN)).toBe('/');
        expect(safeNotificationUrl('/x', 'not a url')).toBe('/');
    });
});
