import { describe, it, expect } from 'vitest';
import dayjs from 'dayjs';
import { dayBoundaries, deriveTitleFromBody, stepDueDateTime } from './taskForm';

describe('deriveTitleFromBody', () => {
    it('uses the first non-empty line, trimmed and capped', () => {
        expect(deriveTitleFromBody('\n  hello  \nworld')).toBe('hello');
        expect(deriveTitleFromBody('x'.repeat(300))).toHaveLength(255);
        expect(deriveTitleFromBody('   ')).toBe('');
    });
});

describe('stepDueDateTime', () => {
    it('rolls the date forward past midnight', () => {
        expect(stepDueDateTime('2025-03-10', '23:30', 1)).toEqual({ date: '2025-03-11', time: '00:30' });
    });
    it('rolls the date back before midnight', () => {
        expect(stepDueDateTime('2025-03-10', '00:30', -1)).toEqual({ date: '2025-03-09', time: '23:30' });
    });
    it('skips exact midnight, which means "no time"', () => {
        expect(stepDueDateTime('2025-03-10', '23:00', 1)).toEqual({ date: '2025-03-11', time: '01:00' });
    });
});

describe('dayBoundaries', () => {
    it('uses calendar days, not 24 h, across DST', () => {
        // Any zone: the boundaries must be local midnights.
        const b = dayBoundaries(new Date(2025, 2, 9, 12));
        for (const v of [b.todayStart, b.tomorrowStart, b.dayAfterTomorrowStart, b.weekEndExclusive]) {
            expect(dayjs(v).hour()).toBe(0);
        }
        expect(dayjs(b.weekEndExclusive).format('YYYY-MM-DD')).toBe('2025-03-16');
    });
});
