# Committing into an empty table cell can remove the final character or split an emoji

## Environment

I built the unmodified [Muya package at b354187](https://github.com/marktext/marktext/tree/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya) with Node 22.22.2 on Windows 11. Chromium 156.0.8078.4 and WebKit 27.2 reproduced the result. This exercises the [MarkText rich editor](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/desktop/src/renderer/src/components/editorWithTabs/editor.vue#L1815) through Muya's own composition listeners. I replayed the DOM state and composition events in a browser. I did not use the Electron shell or a physical keyboard IME.

## Reproduction

Open a table with an empty first header cell. Start composition there, then replace the entire temporary text node with the committed text. This simulates a composition that consumes the zero-width placeholder.

```js
const markdown = '|     | 乙  |\n| --- | --- |\n| 丙  | 丁  |\n'
const editor = new Muya(document.body.appendChild(document.createElement('div')), { markdown })
editor.init()
editor.focus()
const root = editor.domNode
const cell = root.querySelector('.mu-table-cell-content')
root.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
console.log(cell.textContent === '\u200B')
const data = '甲🌱'
cell.textContent = data
getSelection().collapse(cell.firstChild, data.length)
root.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data }))
editor.flush()
console.log(JSON.stringify(editor.getMarkdown()))
```

## Expected

The first cell contains `甲🌱` with no temporary placeholder. The other three cells stay unchanged.

## Actual

The seed check prints `true`. Both engines report `Invalid offset - splits unicode bytes` and the serialized first cell contains `甲\ud83c`, ending with an unpaired high surrogate. With the two-character commit `甲乙`, the cell contains only `甲`.

As a control, repeat on a fresh document with `cell.textContent = data + '\u200B'` and leave the caret just before the seed. The complete commit survives. Chromium's normal CDP composition also left that trailing seed and passed.

[TableCellContent.composeHandler](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/block/content/tableCell/index.ts#L253-L265) removes the final UTF-16 code unit whenever composition began in an empty cell. The [existing test](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/block/content/tableCell/__tests__/composeHandler.spec.ts#L7-L13) describes the case where the seed remains at the end.
