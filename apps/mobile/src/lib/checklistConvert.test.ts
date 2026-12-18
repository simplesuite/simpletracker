import { describe, expect, it } from 'vitest';
import { checklistToText, splitLongLine, textToChecklistEntries } from './checklistConvert';

describe('textToChecklistEntries', () => {
    it('keeps one entry per non-empty line', () => {
        expect(textToChecklistEntries('milk\n\n  eggs  \n')).toEqual([
            { title: 'milk', isCompleted: false },
            { title: 'eggs', isCompleted: false },
        ]);
    });

    it('restores completion state from task-list markers', () => {
        expect(textToChecklistEntries('- [x] done\n- [ ] open\n* [X] also done')).toEqual([
            { title: 'done', isCompleted: true },
            { title: 'open', isCompleted: false },
            { title: 'also done', isCompleted: true },
        ]);
    });

    it('splits lines over 255 characters without losing text', () => {
        const line = Array.from({ length: 120 }, (_, i) => `word${i}`).join(' ');
        const entries = textToChecklistEntries(line)!;
        expect(entries.length).toBeGreaterThan(1);
        expect(entries.every((e) => e.title.length <= 255)).toBe(true);
        expect(entries.map((e) => e.title).join(' ')).toBe(line);
    });

    it('splits a long unbroken string at 255 characters', () => {
        expect(splitLongLine('x'.repeat(600)).map((p) => p.length)).toEqual([255, 255, 90]);
    });

    it('returns null instead of truncating when over 100 items', () => {
        expect(textToChecklistEntries(Array.from({ length: 101 }, (_, i) => `l${i}`).join('\n'))).toBeNull();
        expect(textToChecklistEntries(Array.from({ length: 100 }, (_, i) => `l${i}`).join('\n'))).toHaveLength(100);
    });
});

describe('checklistToText', () => {
    it('writes completion state and round-trips', () => {
        const items = [{ title: 'a', isCompleted: true }, { title: 'b', isCompleted: false }];
        const text = checklistToText(items);
        expect(text).toBe('- [x] a\n- [ ] b');
        expect(textToChecklistEntries(text)).toEqual(items);
    });
});
