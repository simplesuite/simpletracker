export const MAX_ITEM_LENGTH = 255;
export const MAX_ITEMS = 100;

export interface ChecklistEntry {
    title: string;
    isCompleted: boolean;
}

/** Splits `text` into pieces of at most `max` characters, preferring to break after whitespace. */
export function splitLongLine(text: string, max = MAX_ITEM_LENGTH): string[] {
    const parts: string[] = [];
    let rest = text.trim();
    while (rest.length > max) {
        const window = rest.slice(0, max + 1);
        const cut = window.lastIndexOf(' ');
        const at = cut > 0 ? cut : max;
        parts.push(rest.slice(0, at).trim());
        rest = rest.slice(at).trim();
    }
    if (rest) parts.push(rest);
    return parts;
}

/**
 * Turns a text body into checklist entries without dropping anything: blank lines are skipped,
 * `- [x] ` / `- [ ] ` markers (written by checklistToText) restore completion state, and lines
 * over 255 characters are split into several items. Returns null when more than 100 items
 * would result, so the caller can refuse instead of truncating.
 */
export function textToChecklistEntries(body: string): ChecklistEntry[] | null {
    const entries: ChecklistEntry[] = [];
    for (const raw of body.split('\n')) {
        let line = raw.trim();
        if (!line) continue;
        let isCompleted = false;
        const marker = /^[-*]\s+\[([ xX])\]\s*(.*)$/.exec(line);
        if (marker) {
            isCompleted = marker[1] !== ' ';
            line = marker[2].trim();
            if (!line) continue;
        }
        for (const part of splitLongLine(line)) entries.push({ title: part, isCompleted });
    }
    return entries.length > MAX_ITEMS ? null : entries;
}

/** Checklist to markdown task list, so completion state survives in the text body. */
export function checklistToText(items: readonly { title: string; isCompleted: boolean }[]): string {
    return items.map((item) => `- [${item.isCompleted ? 'x' : ' '}] ${item.title}`).join('\n');
}
