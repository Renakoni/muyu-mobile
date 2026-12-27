# Typing after initial focus turns the first ATX heading into a paragraph

Opening a document that starts with a heading puts the caret inside the hidden Markdown marker. Typing before clicking in the document inserts text before the hashes, which removes the heading.

## Environment and scope

Reproduced on Windows in Chromium 156.0.8078.4 and WebKit 27.2 with unmodified [Muya at b354187](https://github.com/marktext/marktext/tree/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya). [MarkText's tab editor](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/desktop/src/renderer/src/components/editorWithTabs/editor.vue#L1815-L1816) requests focus when opening a document. This affects initial focus without a saved selection. The Electron shell was not exercised.

## Steps to reproduce

1. Mount Muya on an empty element with its default styles.

   ```js
   const editor = new Muya(document.querySelector('#editor'), {
       markdown: '### 标题\n',
   });
   editor.init({ focus: false });
   editor.focus();
   ```

2. Inspect `getSelection().anchorNode` and `getSelection().getRangeAt(0).getBoundingClientRect().height`.
3. Type 新 without moving the caret. In Playwright, use `await page.keyboard.insertText('新')`. Call `editor.flush()` and read `editor.getMarkdown()`.

## Expected

A visible caret at the beginning of the heading text. The resulting Markdown should be `### 新标题\n`.

## Actual

The selection is at offset 0 in the hidden `###` text node. Its range has zero height. Typing produces `新### 标题\n`, rendered as a paragraph. This also occurs with default `editor.init()` and with the [fresh tab focus sequence](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/desktop/src/renderer/src/components/editorWithTabs/editor.vue#L1660-L1667). The same operation on a plain first paragraph inserts text at a visible caret.

[Editor.focus()](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/editor/index.ts#L496-L526) uses offset zero for every first block when there is no live selection. For ATX headings the existing `atxHeadingPrefixLength` helper gives the start of the heading body. Restoring a prior selection should keep its original offsets.
