export interface RowLayout {
    y: number;
    height: number;
}

/** Returns a copy of `items` with the element at `from` moved to `to` (indices clamped). */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
    const result = [...items];
    if (from < 0 || from >= result.length) return result;
    const target = Math.max(0, Math.min(to, result.length - 1));
    const [moved] = result.splice(from, 1);
    result.splice(target, 0, moved);
    return result;
}

/**
 * Index the dragged row should land on, given its translation `dy` relative to its own start.
 * All layouts must share one coordinate space (the rows' common parent). Rows without a
 * measured layout are ignored; if the dragged row itself is unmeasured its index is unchanged.
 */
export function getTargetIndex(ids: readonly string[], layouts: Record<string, RowLayout | undefined>, draggedId: string, dy: number): number {
    const from = ids.indexOf(draggedId);
    const dragged = layouts[draggedId];
    if (from < 0 || !dragged) return from;
    const center = dragged.y + dragged.height / 2 + dy;
    let target = 0;
    for (const id of ids) {
        if (id === draggedId) continue;
        const layout = layouts[id];
        if (layout && center > layout.y + layout.height / 2) target += 1;
    }
    return Math.max(0, Math.min(target, ids.length - 1));
}

/** Vertical offset a non-dragged row at `index` needs so the list previews the drop. */
export function getShiftOffset(index: number, from: number, to: number, draggedHeight: number): number {
    if (from < 0 || index === from) return 0;
    if (from < to && index > from && index <= to) return -draggedHeight;
    if (from > to && index >= to && index < from) return draggedHeight;
    return 0;
}
