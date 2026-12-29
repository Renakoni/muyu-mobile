# Copying the whole document drops the label and earlier paragraphs of its final footnote

## Environment

I reproduced this with the unmodified [Muya package at b354187](https://github.com/marktext/marktext/tree/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya) in Chromium 156.0.8078.4 and WebKit 27.2 on Windows 11, using Node 22.22.2. The [desktop editor](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/desktop/src/renderer/src/components/editorWithTabs/editor.vue#L1007) calls the same Select All command and [passes the footnote preference to Muya](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/desktop/src/renderer/src/components/editorWithTabs/editor.vue#L1771). I tested Muya directly, outside Electron.

## Reproduction

Enable footnotes, enter the following Markdown and select the entire document in the rich editor. Copy it and paste into a plain text editor.

```markdown
See[^n]

[^n]: First

    Second
```

The following browser example exercises the copy handler directly. Calling Select All twice in edit mode ensures the selection spans the document.

```js
const markdown = 'See[^n]\n\n[^n]: First\n\n    Second\n'
const editor = new Muya(document.body.appendChild(document.createElement('div')), {
  markdown, footnote: true
})
editor.init()
for (const readOnly of [false, true]) {
  editor.setReadOnly(readOnly)
  editor.selectAll()
  if (!readOnly) editor.selectAll()
  const clipboardData = new DataTransfer()
  editor.domNode.dispatchEvent(new ClipboardEvent('copy', {
    clipboardData, bubbles: true, cancelable: true
  }))
  console.log(JSON.stringify([editor.getMarkdown(), clipboardData.getData('text/plain')]))
}
editor.destroy()
```

## Expected

Both strings should contain the full document, including the footnote label and both paragraphs.

## Actual

Both engines log the same pair in each mode.

```json
["See[^n]\n\n[^n]: First\n\n    Second\n","See[^n]\n\nSecond\n"]
```

The clipboard loses `[^n]: First` and turns the remaining paragraph into ordinary body text. A selection starting inside a footnote and ending in the body also loses the label and subsequent selected paragraphs.

[The partial selection serializer](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/clipboard/copyData.ts#L236-L287) handles quotes and lists as containers but falls through to a single paragraph for a footnote. The loss occurs when building the selected Markdown, before the [HTML clipboard renderer](https://github.com/marktext/marktext/pull/4544) sees it.
