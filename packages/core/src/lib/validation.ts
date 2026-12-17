export interface ValidationResult {
    valid: boolean;
    error?: string;
}

/**
 * Validates a note title.
 * Note titles can be empty but cannot exceed 255 characters (trimmed).
 */
export function validateNoteTitle(title: string): ValidationResult {
    const trimmedLength = title.trim().length;
    if (trimmedLength > 255) {
        return { valid: false, error: 'Note title must not exceed 255 characters' };
    }
    return { valid: true };
}

/**
 * Validates a task title.
 * Task titles are required and must be between 1 and 255 characters (trimmed).
 */
export function validateTaskTitle(title: string): ValidationResult {
    const trimmedLength = title.trim().length;
    if (trimmedLength < 1) {
        return { valid: false, error: 'Task title must be between 1 and 255 characters' };
    }
    if (trimmedLength > 255) {
        return { valid: false, error: 'Task title must be between 1 and 255 characters' };
    }
    return { valid: true };
}

/**
 * Validates a subtask title.
 * Subtask titles are required and must be between 1 and 255 characters (trimmed).
 */
export function validateSubtaskTitle(title: string): ValidationResult {
    const trimmedLength = title.trim().length;
    if (trimmedLength < 1) {
        return { valid: false, error: 'Subtask title must be between 1 and 255 characters' };
    }
    if (trimmedLength > 255) {
        return { valid: false, error: 'Subtask title must be between 1 and 255 characters' };
    }
    return { valid: true };
}

/**
 * Validates a project name.
 * Project names are required and must be between 1 and 100 characters (trimmed).
 */
export function validateProjectName(name: string): ValidationResult {
    const trimmedLength = name.trim().length;
    if (trimmedLength < 1) {
        return { valid: false, error: 'Project name must be between 1 and 100 characters' };
    }
    if (trimmedLength > 100) {
        return { valid: false, error: 'Project name must be between 1 and 100 characters' };
    }
    return { valid: true };
}

/**
 * Validates a note body.
 * Note bodies can be empty but cannot exceed 100,000 characters (trimmed).
 */
export function validateNoteBody(body: string): ValidationResult {
    const trimmedLength = body.trim().length;
    if (trimmedLength > 100000) {
        return { valid: false, error: 'Note body must not exceed 100,000 characters' };
    }
    return { valid: true };
}

export const RECURRENCE_UNITS = ['minutes', 'hours', 'days', 'weeks', 'months'] as const;
export const MAX_RECURRENCE_INTERVAL = 1000;

/**
 * Validates a recurrence setting: the interval must be a whole number from 1 to
 * 1000 and the unit one of the supported units. An interval of 0 or less would
 * silently stop the series or spawn tasks in the past, and a fractional one
 * produces odd due dates.
 */
export function validateRecurrence(interval: unknown, unit: unknown): ValidationResult {
    if (typeof interval !== 'number' || !Number.isInteger(interval) || interval < 1 || interval > MAX_RECURRENCE_INTERVAL) {
        return { valid: false, error: `Repeat interval must be a whole number from 1 to ${MAX_RECURRENCE_INTERVAL}` };
    }
    if (typeof unit !== 'string' || !(RECURRENCE_UNITS as readonly string[]).includes(unit)) {
        return { valid: false, error: 'Repeat unit must be minutes, hours, days, weeks or months' };
    }
    return { valid: true };
}
