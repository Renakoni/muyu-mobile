// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import { Muya } from '../../muya';
import { createTextSelectionState } from '../../selection/state';
import { getClipBoardHtml } from '../../utils/marked/getClipboardHtml';

// Copy-as-HTML / copy-as-rich must render footnote definitions in the clipboard
// HTML the same way the static / export render path does. muyajs passed the
// `footnote` option into marked; muya's `getClipBoardHtml` dropped it.
const MD = 'See the note[^1].\n\n[^1]: The footnote body.';

it.each([
    ['See[^n]\n\n[^n]: First\n\n    Second\n', 'ee[^n]\n\n[^n]: First\n\n    Sec\n'],
    ['[^n]: First\n\n    Second\n\nSee[^n]\n', '[^n]: irst\n\n    Second\n\nSee\n'],
])('keeps the selected part of a footnote at a copy boundary: %s', (markdown, expected) => {
    const host = document.createElement('div');
    document.body.append(host);
    const muya = new Muya(host, { markdown, footnote: true });
    try {
        muya.init();
        const first = muya.editor.scrollPage!.firstContentInDescendant()!;
        const last = muya.editor.scrollPage!.lastContentInDescendant()!;
        const a = { block: first, path: first.path, offset: 1 };
        const b = { block: last, path: last.path, offset: 3 };
        for (const selection of [createTextSelectionState(a, b), createTextSelectionState(b, a)]) {
            muya.setSelection(selection);
            expect(muya.editor.clipboard.getClipboardData().text).toBe(expected);
        }
    }
    finally {
        muya.destroy();
        muya.domNode.remove();
    }
});

describe('getClipBoardHtml — footnote rendering', () => {
    it('renders footnote definitions when footnote is enabled', () => {
        const html = getClipBoardHtml(MD, { footnote: true });
        expect(html).toContain('footnote-block');
    });

    it('leaves footnote definitions unrendered when footnote is disabled', () => {
        const html = getClipBoardHtml(MD, { footnote: false });
        expect(html).not.toContain('footnote-block');
    });
});
