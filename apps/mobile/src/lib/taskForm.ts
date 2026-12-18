import dayjs from 'dayjs';

/** Title for a task that has only a body: first non-empty line, trimmed, max 255 chars. */
export function deriveTitleFromBody(body: string): string {
    const line = body.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 0) ?? '';
    return line.slice(0, 255);
}

/**
 * Moves a due date + "HH:mm" time by whole hours, rolling the date when the step
 * crosses midnight. Midnight itself means "no time" in storage, so a step that
 * lands on 00:00 continues one more hour in the same direction.
 */
export function stepDueDateTime(
    date: string | undefined,
    time: string | undefined,
    hours: number,
    now: dayjs.Dayjs = dayjs()
): { date: string; time: string } {
    let base = date && dayjs(date, 'YYYY-MM-DD').isValid() ? dayjs(date, 'YYYY-MM-DD') : now.startOf('day');
    const match = time ? /^(\d{1,2}):(\d{2})$/.exec(time) : null;
    const h = match ? Number(match[1]) : now.hour();
    const m = match ? Number(match[2]) : 0;
    base = base.hour(h).minute(m).second(0).millisecond(0);
    let next = base.add(hours, 'hour');
    if (next.hour() === 0 && next.minute() === 0) next = next.add(hours, 'hour');
    return { date: next.format('YYYY-MM-DD'), time: next.format('HH:mm') };
}

/** Local-calendar day boundaries (DST safe: no fixed 24 h arithmetic). */
export function dayBoundaries(now: Date = new Date()) {
    const today = dayjs(now).startOf('day');
    return {
        todayStart: today.valueOf(),
        tomorrowStart: today.add(1, 'day').valueOf(),
        dayAfterTomorrowStart: today.add(2, 'day').valueOf(),
        weekEndExclusive: today.add(7, 'day').valueOf(),
    };
}
