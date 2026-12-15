import { describe, expect, it } from 'vitest';
import { toCsv } from '../csv';

describe('toCsv', () => {
    it.each(['=Budget', '+Work', '-Draft', '@Team', '  ＝Budget', '\tHeading', '\rHeading', '\nHeading'])(
        'exports a formula-like string as text (%j)',
        title => {
            expect(toCsv([{ title }])).toBe(`\uFEFFtitle\r\n"'${title}"\r\n`);
        },
    );

    it('quotes multiline descriptions and escapes quotes without changing numeric values', () => {
        expect(toCsv([{ title: 'Notes, "draft"', description: 'Line one\nLine two', amount: -42 }]))
            .toBe('\uFEFFtitle,description,amount\r\n"Notes, ""draft""","Line one\nLine two",-42\r\n');
    });

    it('protects headers and leaves empty exports empty', () => {
        expect(toCsv([{ '@Heading': null }])).toBe('\uFEFF"\'@Heading"\r\n\r\n');
        expect(toCsv([])).toBe('');
    });
});
