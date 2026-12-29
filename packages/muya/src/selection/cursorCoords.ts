import { isElement } from '../utils';

export function getCursorCoords(preferEnd = false): DOMRect | null {
    const sel = document.getSelection();
    let range;
    let rect: DOMRect | null = null;

    if (sel?.rangeCount) {
        range = sel.getRangeAt(0).cloneRange();
        if (range.getClientRects) {
            let rects: DOMRectList | null = range.getClientRects();
            if (rects.length === 0) {
                const node = range.startContainer;
                // Chromium gives a trailing line break its own line box but
                // returns no range rect for the caret inside its newline.
                if (isElement(node))
                    rects = node.getClientRects();
                else if (range.collapsed && node.textContent === '\n') {
                    const line = node.parentElement?.getBoundingClientRect();
                    // An unmeasurable line must still defer arrow navigation to the browser.
                    return line?.height ? line : null;
                }
            }

            // Chromium exposes both sides of a soft wrap for a collapsed
            // range. The last rect is the new line's start (#3510).
            if (rects?.length)
                rect = range.collapsed || preferEnd ? rects[rects.length - 1] : rects[0];
        }
    }

    return rect;
}

export function getSelectionStart(): Node | null {
    const node = document.getSelection()!.anchorNode;

    return node && node.nodeType === Node.TEXT_NODE ? node.parentNode : node;
}

export function getCursorYOffset(paragraph: HTMLElement): { topOffset: number; bottomOffset: number } {
    const coords = getCursorCoords();
    // A missing client rect means an unknown caret position; let navigation leave the block.
    if (coords == null)
        return { topOffset: 0, bottomOffset: 0 };

    const { y } = coords;
    const { height, top } = paragraph.getBoundingClientRect();
    const lineHeight = Number.parseFloat(getComputedStyle(paragraph).lineHeight);
    // The layout engine can round a 25.6px line to 25.59375px. Round
    // distances on both sides so one visible line still counts as one.
    const topOffset = Math.round((y - top) / lineHeight);
    const bottomOffset = Math.round((top + height - lineHeight - y) / lineHeight);

    return { topOffset, bottomOffset };
}
