# An IME commit disappears from Markdown if the caret moves to another paragraph before compositionend

## Environment

I built the unmodified [Muya package at b354187](https://github.com/marktext/marktext/tree/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya) with Node 22.22.2 on Windows 11. Chromium 156.0.8078.4 and WebKit 27.2 reproduced the result. I replayed the event order in a browser using the editor included in [MarkText's tab view](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/desktop/src/renderer/src/components/editorWithTabs/editor.vue#L1815). This is a synthetic composition sequence. I did not verify it in the Electron shell or on a particular physical IME.

## Reproduction

Start with two paragraphs. Commit text into the first, but move the collapsed caret into the second before the browser delivers the final composition event. There is no selection spanning paragraphs.

```js
const markdown = '原文\n\n下段\n'
const editor = new Muya(document.body.appendChild(document.createElement('div')), { markdown })
editor.init()
editor.focus()
const root = editor.domNode
const [first, second] = root.querySelectorAll('p .mu-content')
const text = element => document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()
getSelection().collapse(text(first), 2)
root.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
const data = '中文'
first.textContent = '原文' + data
getSelection().collapse(text(second), 1)
root.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data }))
editor.flush()
console.log(first.textContent, JSON.stringify(editor.getMarkdown()))
```

Now type `一` at the caret in the second paragraph and call `editor.flush()` and `editor.getMarkdown()` again.

## Expected

The first paragraph contains `原文中文` in the editor and in the saved document. Typing in the second paragraph produces `原文中文\n\n下一段\n`.

## Actual

The DOM shows `原文中文` but the first Markdown result is `原文\n\n下段\n`. The next result is `原文\n\n下一段\n`. The inserted text is still missing from the first paragraph.

[Content event routing](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/editor/index.ts#L368-L414) looks up the block at the current selection. In this event order the caret has already left the block that received the committed text. In a control run with Chromium CDP, the browser kept the commit in the first paragraph and the next character also went there.
