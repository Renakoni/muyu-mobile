import type { TBlockPath } from '../block/types';
import type { TState } from '../state/types';
import type { ISelectionEndpoint, ITextSelectionState } from './types';
import { SelectionType } from './types';

// Zero-based source-mode line and character coordinates.
export interface IIndexPosition {
    line: number;
    ch: number;
}

export interface IIndexCursor {
    anchor: IIndexPosition | null;
    focus: IIndexPosition | null;
}

// ASCII markers must survive Markdown parsing as literal text and be unlikely
// to occur in documents. Non-ASCII control/PUA markers may be stripped.
const ANCHOR_SENTINEL = 'mUyAcUrSoRzZqAnChOr9x7kPvWb';
const FOCUS_SENTINEL = 'mUyAcUrSoRzZqFoCuS4t2nDhGj';

function _clampOffset(offset: number, length: number): number {
    if (!Number.isInteger(offset))
        return 0;

    return Math.min(Math.max(offset, 0), length);
}

// Return null when either source line no longer exists.
export function injectSentinels(
    markdown: string,
    cursor: IIndexCursor,
): string | null {
    const { anchor, focus } = cursor;
    if (!anchor || !focus)
        return null;

    const lines = markdown.split('\n');
    const isValidLine = (line: number): boolean =>
        Number.isInteger(line) && line >= 0 && line < lines.length;

    if (!isValidLine(anchor.line) || !isValidLine(focus.line))
        return null;

    const anchorText = lines[anchor.line]!;
    const focusText = lines[focus.line]!;
    const anchorCh = _clampOffset(anchor.ch, anchorText.length);
    const focusCh = _clampOffset(focus.ch, focusText.length);

    if (anchor.line === focus.line) {
        const min = Math.min(anchorCh, focusCh);
        const max = Math.max(anchorCh, focusCh);
        const first = anchorText.substring(0, min);
        const middle = anchorText.substring(min, max);
        const last = anchorText.substring(max);
        lines[anchor.line]
            = first
                + (anchorCh <= focusCh ? ANCHOR_SENTINEL : FOCUS_SENTINEL)
                + middle
                + (anchorCh <= focusCh ? FOCUS_SENTINEL : ANCHOR_SENTINEL)
                + last;
    }
    else {
        lines[anchor.line]
            = anchorText.substring(0, anchorCh) + ANCHOR_SENTINEL + anchorText.substring(anchorCh);
        lines[focus.line]
            = focusText.substring(0, focusCh) + FOCUS_SENTINEL + focusText.substring(focusCh);
    }

    return lines.join('\n');
}

// Read both endpoints from a temporary parse. The live view, history and
// heading IDs never see marker text. Offsets refer to the clean document.
export function resolveSentinelCursor(state: TState[]): ITextSelectionState | null {
    let anchor: ISelectionEndpoint | null = null;
    let focus: ISelectionEndpoint | null = null;
    function visit(text: string, path: TBlockPath) {
        const a = text.indexOf(ANCHOR_SENTINEL);
        const f = text.indexOf(FOCUS_SENTINEL);
        if (a >= 0)
            anchor = { path, offset: f >= 0 && f < a ? a - FOCUS_SENTINEL.length : a };
        if (f >= 0)
            focus = { path, offset: a >= 0 && a < f ? f - ANCHOR_SENTINEL.length : f };
    }
    function walk(nodes: TState[], prefix: TBlockPath) {
        for (const [i, node] of nodes.entries()) {
            if (anchor && focus)
                return;
            if ('children' in node) {
                walk(node.children, [...prefix, i, 'children']);
            }
            else {
                visit(node.text, [...prefix, i, 'text']);
                if (node.name === 'code-block')
                    visit(node.meta.lang, [...prefix, i, 'meta', 'lang']);
            }
        }
    }
    walk(state, []);
    if (!anchor && !focus)
        return null;
    return { kind: SelectionType.TEXT, anchor: anchor ?? focus!, focus: focus ?? anchor! };
}

// Mutate the supplied state at a text path with a clamped offset.
// Return false when the path has no string text; callers must supply a throwaway clone.
function _injectSentinelAtPath(
    state: TState[],
    path: readonly (string | number)[],
    offset: number,
    sentinel: string,
): boolean {
    if (path.length === 0)
        return false;

    let node: unknown = state;
    for (let i = 0; i < path.length - 1; i++) {
        if (node == null || typeof node !== 'object')
            return false;
        node = (node as Record<string | number, unknown>)[path[i]!];
    }

    const key = path[path.length - 1]!;
    if (node == null || typeof node !== 'object')
        return false;

    const holder = node as Record<string | number, unknown>;
    const text = holder[key];
    if (typeof text !== 'string')
        return false;

    const at = _clampOffset(offset, text.length);
    holder[key] = text.substring(0, at) + sentinel + text.substring(at);

    return true;
}

// Insert markers into the supplied cloned state at the selection endpoints.
// Return null when neither endpoint resolves to text.
export function injectStateSentinels(
    state: TState[],
    selection: ITextSelectionState,
): TState[] | null {
    const anchorPath = selection.anchor.path;
    const focusPath = selection.focus.path;
    const anchorOffset = selection.anchor.offset;
    const focusOffset = selection.focus.offset;

    const sameBlock
        = anchorPath.length === focusPath.length
            && anchorPath.every((seg, i) => seg === focusPath[i]);

    const inject = (
        path: readonly (string | number)[],
        offset: number,
        sentinel: string,
    ): boolean => _injectSentinelAtPath(state, path, offset, sentinel);

    if (!sameBlock) {
        const anchorOk = inject(anchorPath, anchorOffset, ANCHOR_SENTINEL);
        const focusOk = inject(focusPath, focusOffset, FOCUS_SENTINEL);

        return anchorOk || focusOk ? state : null;
    }

    // Same block: inject the earlier offset first (unshifted), then the later
    // one shifted by the first sentinel's length.
    let ok: boolean;
    if (anchorOffset <= focusOffset) {
        ok = inject(anchorPath, anchorOffset, ANCHOR_SENTINEL);
        ok = inject(focusPath, focusOffset + ANCHOR_SENTINEL.length, FOCUS_SENTINEL) || ok;
    }
    else {
        ok = inject(focusPath, focusOffset, FOCUS_SENTINEL);
        ok = inject(anchorPath, anchorOffset + FOCUS_SENTINEL.length, ANCHOR_SENTINEL) || ok;
    }

    return ok ? state : null;
}

// Scan without allocating a line array for large documents.
function _lineColAt(markdown: string, idx: number): IIndexPosition {
    let line = 0;
    for (let i = 0; i < idx; i++) {
        if (markdown.charCodeAt(i) === 10 /* \n */)
            line++;
    }
    const lastNewline = idx === 0 ? -1 : markdown.lastIndexOf('\n', idx - 1);

    return { line, ch: idx - (lastNewline + 1) };
}

// Table serialization pads cells. Match the characters on the target
// line in order, allowing the amount of horizontal whitespace to differ.
function _column(model: string, original: string, ch: number): number {
    if (model === original)
        return ch;

    let at = 0;
    for (let i = 0; i < ch; i++) {
        if (model[i] !== original[at]) {
            if (/[ \t]/.test(model[i]))
                continue;
            while (/[ \t]/.test(original[at]))
                at++;
            if (model[i] !== original[at])
                return Math.min(ch, original.length);
        }
        at++;
    }
    return at;
}

// A source view can retain blank lines that the block serializer drops,
// or omit separators it inserts. Walk in order so identical paragraphs
// remain distinct. No whole-document diff is needed.
function _project(position: IIndexPosition, model: string[], original: string[]): IIndexPosition {
    let line = 0;
    for (let i = 0; i <= position.line; i++) {
        if (model[i].trim()) {
            while (line < original.length && !original[line].trim())
                line++;
        }
        else if (original[line]?.trim()) {
            continue;
        }
        if (i < position.line)
            line++;
    }

    if (line >= original.length)
        return position;
    return { line, ch: _column(model[position.line], original[line], position.ch) };
}

// Resolve both markers to sentinel-free line/ch coordinates.
export function locateSentinelOffsets(markdown: string, source?: string): IIndexCursor | null {
    const a = markdown.indexOf(ANCHOR_SENTINEL);
    const f = markdown.indexOf(FOCUS_SENTINEL);
    if (a < 0 && f < 0)
        return null;

    const clean = markdown.replace(ANCHOR_SENTINEL, '').replace(FOCUS_SENTINEL, '');
    const start = a < 0 ? f : f >= 0 && f < a ? a - FOCUS_SENTINEL.length : a;
    const end = f < 0 ? a : a >= 0 && a < f ? f - ANCHOR_SENTINEL.length : f;
    const anchor = _lineColAt(clean, start);
    const focus = end === start ? anchor : _lineColAt(clean, end);
    if (source === undefined || clean === source)
        return { anchor, focus };

    const model = clean.split('\n');
    const original = source.split(/\r\n?|\n/);
    const projected = _project(anchor, model, original);
    return { anchor: projected, focus: end === start ? projected : _project(focus, model, original) };
}
