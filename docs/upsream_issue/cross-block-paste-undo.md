# Undoing a paste over two paragraphs leaves the selected text deleted

A single paste over a multi-paragraph selection produces two history entries. The first Undo removes the pasted text but leaves the original selection missing. Saving at that point writes an intermediate document the user never entered.

## Environment

Reproduced on Windows with Chromium 156.0.8078.4 and the unmodified [Muya package at b354187](https://github.com/marktext/marktext/tree/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya). The [MarkText tab editor](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/desktop/src/renderer/src/components/editorWithTabs/editor.vue#L1815) uses this editor for WYSIWYG editing. I tested Muya directly with its default options and a plain-text clipboard event. I have not tested the Electron shell.

## Steps to reproduce

1. Open two paragraphs containing `甲乙丙` and `丁戊己`.
2. Select from after `甲` through `丁`, including the paragraph break. The reverse selection also reproduces the problem.
3. Paste `春天🌱` as plain text. The resulting paragraph reads `甲春天🌱戊己`.
4. Undo once, then inspect the document and selection.

The following code drives the same edit in a page with an empty `<div id="editor"></div>` and Muya imported from `@muyajs/core`. It uses a synthetic paste event so it can run without system clipboard permission.

```js
const m = new Muya(document.getElementById('editor'), {
    markdown: '甲乙丙\n\n丁戊己\n',
})
m.init()
m.focus()
const walker = document.createTreeWalker(m.domNode, NodeFilter.SHOW_TEXT)
const first = walker.nextNode()
const second = walker.nextNode()
getSelection().setBaseAndExtent(first, 1, second, 1)
const clipboardData = new DataTransfer()
clipboardData.setData('text/plain', '春天🌱')
m.domNode.dispatchEvent(new ClipboardEvent('paste', {
    clipboardData, bubbles: true, cancelable: true,
}))
await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
m.flush()
console.log(m.getMarkdown())
m.undo()
console.log(m.getMarkdown(), getSelection().toString())
```

## Expected and actual results

One Undo should restore both original paragraphs and select `乙丙\n\n丁`. One Redo should restore the pasted result.

| Operation | Actual Markdown | Selected text |
| --- | --- | --- |
| Paste | `甲春天🌱戊己\n` | Empty |
| First Undo | `甲戊己\n` | Empty |
| Second Undo | `甲乙丙\n\n丁戊己\n` | `乙丙\n\n丁` |
| First Redo | `甲戊己\n` | Empty |
| Second Redo | `甲春天🌱戊己\n` | Empty |

The two non-empty `json-change` operations on paste publish `甲戊己\n` followed by `甲春天🌱戊己\n`. In [pasteExternalData](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/clipboard/paste.ts#L642-L646), the selected range is cut before the asynchronous paste pipeline runs. The later insertion starts a separate transaction.
