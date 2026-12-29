# Replacing a document slows down when the last section is folded

## Environment

I used the unmodified [Muya package at b354187](https://github.com/marktext/marktext/tree/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya), built with Node 22.22.2 on Windows 11. Chromium 156.0.8078.4 and WebKit 27.2 both showed the same behavior. I ran the package in a browser. The [desktop source-mode handoff](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/desktop/src/renderer/src/components/editorWithTabs/editor.vue#L1552) calls the same method. I did not time the Electron UI.

## Reproduction

Open a document with many short paragraphs and a single heading near the end. Collapse the heading, edit the first character in source mode and return to the rich editor. Compare this with the same change while the heading stays expanded.

The following browser example isolates the synchronous replacement.

```js
for (const n of [80, 1000, 2000]) {
  for (const folded of [false, true]) {
    const markdown = 'start\n\n' + 'paragraph\n\n'.repeat(n) + '## last\n\nbody\n'
    const editor = new Muya(document.body.appendChild(document.createElement('div')), { markdown })
    editor.init()
    const toggle = editor.domNode.querySelector('h2 [aria-expanded]')
    if (folded) toggle.click()
    console.assert(toggle.getAttribute('aria-expanded') === String(!folded))
    const start = performance.now()
    editor.replaceContent('x' + markdown)
    console.log(n, folded, Math.round(performance.now() - start))
    console.assert(editor.getMarkdown() === 'x' + markdown)
    editor.destroy()
    editor.domNode.remove()
  }
}
```

## Expected

Collapsing the final section hides only one paragraph. Returning from source mode should take about the same time in both cases.

## Actual

With 2,000 repeated paragraphs, Chromium took 130 ms with the section expanded and 480 ms with it folded. WebKit took 205 ms and 601 ms respectively. The document contents were correct.

In a separate run I counted calls to `DOMTokenList.toggle` for `mu-folded-content` during replacement alone. Both engines made 126,253 calls at 500 paragraphs and 502,503 calls at 1,000 paragraphs with the final section folded. Both made zero such calls with the same section expanded.

While [emptying the old tree](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/block/base/parent.ts#L231), [each removal](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/block/base/treeNode.ts#L259) triggers a [scan of all remaining siblings](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/block/folding.ts#L49-L88) until the folded heading itself is removed. The discarded tree never needs to display those intermediate states.
