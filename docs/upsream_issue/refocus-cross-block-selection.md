# Returning focus to Muya collapses a selection spanning two paragraphs

## Environment and scope

Reproduced in Chromium 156.0.8078.4 on Windows with [unmodified Muya at b354187](https://github.com/marktext/marktext/tree/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya). The [MarkText editor](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/desktop/src/renderer/src/components/editorWithTabs/editor.vue#L1635-L1679) blurs Muya when opening the command palette and focuses its DOM host before calling `focus()` on return. I tested this sequence with Muya outside Electron.

## Steps to reproduce

Run the following in a page with Muya and an empty `<div id="editor"></div>`.

```js
const editor = new Muya(document.querySelector('#editor'), {
    markdown: '甲乙丙\n\n丁戊己\n',
});
editor.init();
editor.focus();
const walker = document.createTreeWalker(editor.domNode, NodeFilter.SHOW_TEXT);
const first = walker.nextNode();
const second = walker.nextNode();
getSelection().setBaseAndExtent(second, 1, first, 1);
console.log(getSelection().toString(), editor.getSelectionState());

editor.blur(true, true);
editor.domNode.focus();
editor.focus();
console.log(getSelection().toString(), editor.getSelectionState());
```

## Expected result

Both logs show `乙丙\n\n丁`. The anchor is in paragraph two at offset 1 and the focus is in paragraph one at offset 1. A command acting on the selection should still receive both paragraphs.

## Actual result

The second log has an empty string. Both endpoints are at offset 0 of paragraph one. A forward selection also collapses. With `blur(false, true)`, the native range survives `domNode.focus()` and collapses on the subsequent `editor.focus()`.

[PR #4504](https://github.com/marktext/marktext/pull/4504) restored the caret for single-block commands. [Editor.focus](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/editor/index.ts#L487-L503) applies both offsets to one block. The saved selection already contains both paths and their original direction.
