# Saving a Mermaid block loses fence metadata and can split it into multiple blocks

## Environment

I built the unmodified [Muya package at b354187](https://github.com/marktext/marktext/tree/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya) with Node 22.22.2 on Windows 11. Chromium 156.0.8078.4 and WebKit 27.2 reproduced the result. I used the browser editor directly. The [MarkText tab editor](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/desktop/src/renderer/src/components/editorWithTabs/editor.vue#L1815) also uses Muya for the rich editor. I did not run the Electron shell.

## Reproduction

1. Open this Markdown in the rich editor.

   ````markdown
   Intro

   ~~~~mermaid title="Flow"
   graph LR
   A-->B
   ~~~~
   ````

2. Type `x` before `Intro`. Leave the diagram untouched.
3. Read the Markdown and inspect the opening fence.

I get `xIntro` in the first paragraph, but the opening fence now contains just three backticks followed by `mermaid` and `title="Flow"` has disappeared. I expected an edit to the paragraph to preserve the diagram's info string.

## Content loss on reopen

This additional example uses an unfinished diagram with a literal line of three backticks. Rendering a diagram is unnecessary for this check. The outer tilde fence encloses the entire draft.

````js
const markdown = 'Intro\n\n~~~~mermaid title="Flow"\ngraph LR\n```\nA-->B\n~~~~\n'
const editor = new Muya(document.body.appendChild(document.createElement('div')), { markdown })
editor.init()
const blocks = () => editor.getState().map(({ name, text }) => [name, text])
console.log(JSON.stringify(blocks()))
const saved = editor.getMarkdown()
console.log(saved)
editor.setContent(saved)
console.log(JSON.stringify(blocks()))
````

The first state includes one diagram with three lines of source. Serialization uses three backticks as delimiters, so the interior line ends the diagram on reopen. Muya then reports a diagram containing only `graph LR`, a paragraph containing `A-->B` and an empty code block. The original paragraph stays intact. Saving and reopening should retain the diagram as a single block with its entire source.

The [diagram import path](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/state/markdownToState.ts#L473-L488) passes only the type and body to the diagram state. [Diagram serialization](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/state/stateToMarkdown.ts#L496) always emits triple backticks. This case takes a separate path from the ordinary code fences covered by [#4846](https://github.com/marktext/marktext/pull/4846) and [#5600](https://github.com/marktext/marktext/pull/5600).
