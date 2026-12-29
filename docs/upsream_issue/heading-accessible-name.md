# Heading names include action buttons and change when the section is folded

## Environment

I built the unmodified [Muya package at b354187](https://github.com/marktext/marktext/tree/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya) with Node 22.22.2 on Windows 11. Chromium 156.0.8078.4 and WebKit 27.2 reproduced the result. I tested the accessibility tree of a read-only document using [the same reading-mode API as MarkText](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/desktop/src/renderer/src/components/editorWithTabs/editor.vue#L770). I did not run Electron or a screen reader.

## Reproduction

1. Open a file with an ATX heading followed by a paragraph and enable reading mode.
2. Inspect the heading's accessible name.
3. Activate the fold button and inspect the same heading again.

This browser setup creates the document.

```js
const editor = new Muya(document.body.appendChild(document.createElement('div')), {
  markdown: '# Early spring\n\nBody\n',
})
editor.init()
editor.setReadOnly(true)
```

The following Playwright commands show the heading name and the two child buttons.

```js
const heading = page.locator('h1')
console.log(await heading.ariaSnapshot())
await heading.locator('[aria-expanded]').evaluate(button => button.click())
console.log(await heading.ariaSnapshot())
```

## Expected

The name stays “Early spring”. The copy and fold controls keep their own names and the fold button exposes its state. A user navigating by headings can identify the title without hearing the actions for each heading.

## Actual

| State | Name of the level-one heading |
| --- | --- |
| Expanded | Copy anchor link to this heading Fold this section # Early spring |
| Collapsed | Copy anchor link to this heading Unfold this section # Early spring |

Both buttons are also exposed individually. [ATX heading creation](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/block/commonMark/atxHeading/index.ts#L24-L34) appends the controls before the content. They contribute to the name even when the title has no inline formatting.
