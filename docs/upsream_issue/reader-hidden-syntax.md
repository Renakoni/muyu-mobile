# Reading mode exposes hidden Markdown delimiters and link destinations as text

## Environment

I built the unmodified [Muya package at b354187](https://github.com/marktext/marktext/tree/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya) with Node 22.22.2 on Windows 11. Chromium 156.0.8078.4 and WebKit 27.2 reproduced the result. The [desktop reading-mode switch](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/desktop/src/renderer/src/components/editorWithTabs/editor.vue#L770) calls `setReadOnly`. I inspected the browser accessibility tree. I did not run the Electron shell or test speech output.

## Reproduction

With Muya available in an otherwise empty page, run the following code.

```js
const markdown = '**Check** [map](https://a.test/legend)\n\nText $a^2+b$.\n'
const editor = new Muya(document.body.appendChild(document.createElement('div')), { markdown })
editor.init()
editor.setReadOnly(true)
```

Inspect the first two paragraphs in the browser's accessibility pane. In Playwright, `await page.locator('.mu-container').ariaSnapshot()` shows the same extra text in both engines.

## Expected

The first paragraph should expose “Check” in a strong element and “map” as a link. The destination should remain available as the link target. The second paragraph should expose the mathematical expression once.

## Actual

The first paragraph has separate text nodes for the asterisks, brackets, parentheses and the complete destination. The second exposes the delimiters and raw TeX alongside the rendered formula.

```text
- paragraph:
  - text: "**"
  - strong: Check
  - text: "** ["
  - link "map":
    - /url: https://a.test/legend
  - text: "](https://a.test/legend)"
- paragraph:
  - text: Text $ a^2+b
  - math: a 2 + b
  - text: $ .
```

Chromium's `Accessibility.getFullAXTree` also lists the URL, dollar signs and raw `a^2+b` as non-ignored `StaticText` nodes. The [inline syntax styles](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/assets/styles/inlineSyntax.css#L6-L30) make these spans visually disappear, but their text remains exposed in reading mode.
