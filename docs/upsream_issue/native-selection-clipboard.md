# Copy can use the previous word when a native selection ends on a footnote backlink

## Environment

Reproduced with the unmodified [Muya package at b354187](https://github.com/marktext/marktext/tree/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya), built with Node 22.22.2 on Windows 11, in Chromium 156.0.8078.4 and WebKit 27.2. I tested the package directly in both editing and reading modes. The [MarkText editor with footnotes enabled](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/desktop/src/renderer/src/components/editorWithTabs/editor.vue#L1771) uses these selection and clipboard handlers. I did not run the Electron shell.

## Reproduction

Select just the word `See`, extend the native selection through the final backlink and copy. The example below uses the browser's Select All command to reproduce the boundary. Muya's own Select All command targets the last editable character and does not trigger this stale selection.

```js
const markdown = 'See[^n]\n\n[^n]: First\n\n    Second\n'
const editor = new Muya(document.body.appendChild(document.createElement('div')), {
  markdown, footnote: true
})
editor.init()
editor.focus()
const first = editor.domNode.querySelector('p .mu-content .mu-plain-text').firstChild
const selection = getSelection()
selection.setBaseAndExtent(first, 0, first, 3)
await new Promise(resolve => setTimeout(resolve, 70))
document.execCommand('selectAll')
await new Promise(resolve => setTimeout(resolve, 70))
const clipboardData = new DataTransfer()
editor.domNode.dispatchEvent(new ClipboardEvent('copy', {
  clipboardData, cancelable: true, bubbles: true
}))
console.log(selection.toString(), selection.focusNode.textContent, clipboardData.getData('text/plain'))
editor.destroy()
```

## Expected

Copy should follow the currently highlighted text through the final paragraph. Selecting only a non-editable control should leave the previous text selection out of clipboard operations.

## Actual

Both engines highlight the document through `Second` and the final `↩︎`. The clipboard contains exactly three characters, `See`. Replacing `editor.focus()` with `editor.setReadOnly(true)` gives the same result.

The native endpoint on the backlink lies outside a content span. [DOM endpoint resolution](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/selection/dom.ts#L29) returns null, so [the selection state](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/selection/index.ts#L134) still refers to the previous word. This happens before the selected blocks are serialized to Markdown.
