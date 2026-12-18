import { describe, it, expect } from 'vitest';
import { getShiftOffset, getTargetIndex, moveItem } from './checklistReorder';

const ids = ['a', 'b', 'c', 'd'];
const layouts = Object.fromEntries(ids.map((id, i) => [id, { y: i * 50, height: 50 }]));

describe('moveItem', () => {
    it('moves up and down', () => {
        expect(moveItem(ids, 2, 0)).toEqual(['c', 'a', 'b', 'd']);
        expect(moveItem(ids, 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    });
    it('is a no-op for same index or invalid from, and clamps', () => {
        expect(moveItem(ids, 1, 1)).toEqual(ids);
        expect(moveItem(ids, 9, 0)).toEqual(ids);
        expect(moveItem(ids, 0, 99)).toEqual(['b', 'c', 'd', 'a']);
        expect(moveItem(ids, 3, -5)).toEqual(['d', 'a', 'b', 'c']);
    });
    it('does not mutate the input', () => {
        moveItem(ids, 0, 3);
        expect(ids).toEqual(['a', 'b', 'c', 'd']);
    });
});

describe('getTargetIndex', () => {
    it('stays put with no movement or small movement', () => {
        expect(getTargetIndex(ids, layouts, 'c', 0)).toBe(2);
        expect(getTargetIndex(ids, layouts, 'c', 20)).toBe(2);
        expect(getTargetIndex(ids, layouts, 'c', -20)).toBe(2);
    });
    it('moves up', () => {
        expect(getTargetIndex(ids, layouts, 'c', -60)).toBe(1);
        expect(getTargetIndex(ids, layouts, 'c', -100)).toBe(0);
    });
    it('moves down', () => {
        expect(getTargetIndex(ids, layouts, 'a', 60)).toBe(1);
        expect(getTargetIndex(ids, layouts, 'a', 160)).toBe(3);
    });
    it('clamps at the ends', () => {
        expect(getTargetIndex(ids, layouts, 'c', -5000)).toBe(0);
        expect(getTargetIndex(ids, layouts, 'b', 5000)).toBe(3);
    });
    it('handles unmeasured rows', () => {
        expect(getTargetIndex(ids, {}, 'b', 100)).toBe(1);
        expect(getTargetIndex(ids, { a: layouts.a }, 'b', 100)).toBe(1);
        expect(getTargetIndex(ids, { a: layouts.a, b: layouts.b }, 'b', 100)).toBe(1);
        expect(getTargetIndex(ids, { b: layouts.b, c: layouts.c }, 'b', 100)).toBe(1);
        expect(getTargetIndex(ids, layouts, 'zzz', 10)).toBe(-1);
    });
});

describe('getShiftOffset', () => {
    it('shifts rows between source and target', () => {
        expect(getShiftOffset(1, 0, 2, 50)).toBe(-50);
        expect(getShiftOffset(2, 0, 2, 50)).toBe(-50);
        expect(getShiftOffset(3, 0, 2, 50)).toBe(0);
        expect(getShiftOffset(0, 2, 0, 50)).toBe(50);
        expect(getShiftOffset(1, 2, 0, 50)).toBe(50);
        expect(getShiftOffset(2, 2, 0, 50)).toBe(0);
        expect(getShiftOffset(1, 1, 1, 50)).toBe(0);
    });
});
