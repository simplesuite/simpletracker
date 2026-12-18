import React, { useEffect, useRef, useState } from 'react';

export interface DraftTextOptions {
    /** Stored value. Only replaces the draft while the field is not being edited. */
    value: string;
    /** Called with the draft when editing finishes (blur, Enter, unmount) and it changed. */
    onCommit: (newValue: string) => void;
    /** Enter without Shift. The draft is committed first. */
    onEnter?: () => void;
    /** Focus once, when the field mounts with this set. */
    autoFocus?: boolean;
    /** When false, a blank draft is discarded and the stored value restored. */
    allowEmpty?: boolean;
    maxLength?: number;
    onFocusChange?: (focused: boolean) => void;
}

/**
 * Local draft state for an inline text input that persists to a store.
 *
 * The input is controlled by local state, so typing never waits on the store and
 * the caret stays where the user put it. Nothing is trimmed or validated while
 * typing. The draft is committed on blur, Enter and unmount, and a stored value
 * only replaces the draft when the user is not editing.
 */
export function useDraftText<T extends HTMLInputElement | HTMLTextAreaElement>({
    value,
    onCommit,
    onEnter,
    autoFocus,
    allowEmpty = true,
    maxLength = 255,
    onFocusChange,
}: DraftTextOptions) {
    const [draft, setDraft] = useState(value);
    const draftRef = useRef(draft);
    const valueRef = useRef(value);
    const onCommitRef = useRef(onCommit);
    const allowEmptyRef = useRef(allowEmpty);
    const editingRef = useRef(false);
    const inputRef = useRef<T | null>(null);

    valueRef.current = value;
    onCommitRef.current = onCommit;
    allowEmptyRef.current = allowEmpty;

    const blankRejected = () =>
        !allowEmptyRef.current && draftRef.current.trim() === '' && valueRef.current.trim() !== '';

    // Accept stored changes (sync, toggles, other devices) unless the user is mid-edit.
    useEffect(() => {
        if (!editingRef.current) {
            draftRef.current = value;
            setDraft(value);
        }
    }, [value]);

    // Focus when autoFocus turns on (a new row can mount before its id is known).
    // Only the transition focuses; re-focusing on every render would move the caret.
    useEffect(() => {
        if (autoFocus && inputRef.current && document.activeElement !== inputRef.current) {
            inputRef.current.focus();
        }
    }, [autoFocus]);

    // Commit pending edits when the row goes away.
    useEffect(() => {
        return () => {
            if (editingRef.current && !blankRejected() && draftRef.current !== valueRef.current) {
                onCommitRef.current(draftRef.current);
            }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const commit = () => {
        editingRef.current = false;
        if (blankRejected()) {
            draftRef.current = valueRef.current;
            setDraft(valueRef.current);
            return;
        }
        if (draftRef.current !== valueRef.current) {
            onCommitRef.current(draftRef.current);
        }
    };

    return {
        inputRef,
        value: draft,
        onFocus: () => {
            editingRef.current = true;
            onFocusChange?.(true);
        },
        onChange: (e: React.ChangeEvent<T>) => {
            editingRef.current = true;
            if (e.target.value.length <= maxLength) {
                draftRef.current = e.target.value;
                setDraft(e.target.value);
            }
        },
        onBlur: () => {
            commit();
            onFocusChange?.(false);
        },
        onKeyDown: (e: React.KeyboardEvent) => {
            if (e.key === 'Enter' && !e.shiftKey && onEnter) {
                e.preventDefault();
                commit();
                onEnter();
            }
        },
    };
}
