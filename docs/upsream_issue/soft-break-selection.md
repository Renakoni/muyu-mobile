# Shift+Enter over a selection selects the next characters and typing overwrites them

## Environment

Reproduced on Windows with Chromium 156.0.8078.4 using the unmodified [Muya package at b354187](https://github.com/marktext/marktext/tree/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya). This affects soft line breaks in the [MarkText WYSIWYG editor](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/desktop/src/renderer/src/components/editorWithTabs/editor.vue#L1815). I tested Muya with its default options, outside the Electron shell.

## Steps to reproduce

1. Start with a single paragraph containing `春江花月夜`.
2. Select the middle two characters `江花`. Selecting backwards also reproduces it.
3. Press Shift+Enter once.
4. Type `你好` without moving the caret.

## Expected result

The soft break replaces the selection. The caret should be at the beginning of the new line immediately before `月夜`, so both characters survive the next input. The resulting Markdown should be `春\n你好月夜\n`.

## Actual result

The break itself produces the correct Markdown, `春\n月夜\n`. However, `getSelection().isCollapsed` is false and `getSelection().toString()` returns `月夜`. Typing overwrites those two previously unselected characters. The final Markdown is `春\n你好\n`.

In [Format.shiftEnterHandler](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/block/base/format.ts#L1628-L1637), the cursor endpoints use both original offsets plus one after the selected range has been removed. Both endpoints should use the start offset plus one.
