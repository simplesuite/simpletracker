import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDraftText, type DraftTextOptions } from '../components/useDraftText';

function Field(props: DraftTextOptions) {
    const d = useDraftText<HTMLTextAreaElement>(props);
    return <textarea ref={d.inputRef} value={d.value} onFocus={d.onFocus} onChange={d.onChange} onBlur={d.onBlur} onKeyDown={d.onKeyDown} />;
}

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
});
afterEach(() => {
    act(() => root.unmount());
    host.remove();
});

const input = () => host.querySelector('textarea') as HTMLTextAreaElement;

function type(el: HTMLTextAreaElement, text: string, caret = text.length) {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    act(() => {
        setter.call(el, text);
        el.setSelectionRange(caret, caret);
        el.dispatchEvent(new Event('input', { bubbles: true }));
    });
}
const focus = (el: HTMLElement) => act(() => el.focus());
const blur = (el: HTMLElement) => act(() => el.blur());

/** Mimics a store that trims, rejects nothing, and delivers values one render late. */
function Harness({ initial, onCommit, allowEmpty }: { initial: string; onCommit: (v: string) => void; allowEmpty?: boolean }) {
    const [stored, setStored] = useState(initial);
    return (
        <>
            <Field
                value={stored}
                allowEmpty={allowEmpty}
                onCommit={(v) => {
                    onCommit(v);
                    setStored(v.trim());
                }}
            />
            <button id="remote" onClick={() => setStored('remote')} />
        </>
    );
}

describe('useDraftText', () => {
    it('keeps a trailing space while typing and does not commit per keystroke', () => {
        const onCommit = vi.fn();
        act(() => root.render(<Harness initial="" onCommit={onCommit} />));
        focus(input());
        type(input(), 'hello ');
        expect(input().value).toBe('hello ');
        expect(onCommit).not.toHaveBeenCalled();
    });

    it('keeps the caret when editing mid-string', () => {
        act(() => root.render(<Harness initial="" onCommit={vi.fn()} />));
        focus(input());
        type(input(), 'helo');
        type(input(), 'hello', 3);
        expect(input().selectionStart).toBe(3);
    });

    it('commits on blur, and the trimmed stored value then replaces the draft', () => {
        const onCommit = vi.fn();
        act(() => root.render(<Harness initial="" onCommit={onCommit} />));
        focus(input());
        type(input(), 'abc  ');
        blur(input());
        expect(onCommit).toHaveBeenCalledWith('abc  ');
        expect(input().value).toBe('abc');
    });

    it('does not overwrite text being typed when the stored value changes', () => {
        act(() => root.render(<Harness initial="a" onCommit={vi.fn()} />));
        focus(input());
        type(input(), 'ab');
        act(() => (host.querySelector('#remote') as HTMLButtonElement).click());
        expect(input().value).toBe('ab');
    });

    it('accepts a stored change when not editing', () => {
        act(() => root.render(<Harness initial="a" onCommit={vi.fn()} />));
        act(() => (host.querySelector('#remote') as HTMLButtonElement).click());
        expect(input().value).toBe('remote');
    });

    it('restores the stored value when a blank draft is rejected', () => {
        const onCommit = vi.fn();
        act(() => root.render(<Harness initial="keep" onCommit={onCommit} allowEmpty={false} />));
        focus(input());
        type(input(), '');
        blur(input());
        expect(onCommit).not.toHaveBeenCalled();
        expect(input().value).toBe('keep');
    });

    it('commits pending edits on unmount', () => {
        const onCommit = vi.fn();
        act(() => root.render(<Harness initial="a" onCommit={onCommit} />));
        focus(input());
        type(input(), 'ab');
        act(() => root.render(<div />));
        expect(onCommit).toHaveBeenCalledWith('ab');
    });
});

describe('useDraftText focus', () => {
    it('focuses when autoFocus turns on after mount', () => {
        const Wrap = ({ f }: { f: boolean }) => <Field value="" onCommit={vi.fn()} autoFocus={f} />;
        act(() => root.render(<Wrap f={false} />));
        expect(document.activeElement).not.toBe(input());
        act(() => root.render(<Wrap f={true} />));
        expect(document.activeElement).toBe(input());
    });
});
