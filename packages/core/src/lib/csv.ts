function escapeCsvCell(value: unknown): string {
    const text = value == null ? '' : String(value);
    // Spreadsheet apps may treat a text cell as a formula even when the CSV quotes it.
    const formulaLike = typeof value === 'string'
        && (/^[\t\r\n]/.test(text) || /^[\s\p{Cc}\p{Cf}]*[=+@-]/u.test(text.normalize('NFKC')));
    const cell = formulaLike ? `'${text}` : text;
    return formulaLike || /[",\n\r]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
}

export function toCsv<T extends Record<string, unknown>>(rows: readonly T[]): string {
    if (rows.length === 0) return '';
    const headers = Object.keys(rows[0]);
    const lines = [headers.map(escapeCsvCell).join(',')];
    for (const row of rows) {
        lines.push(headers.map(header => escapeCsvCell(row[header])).join(','));
    }
    return `\uFEFF${lines.join('\r\n')}\r\n`;
}
