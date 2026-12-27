# Replacing a selection across paragraphs with an IME leaves deleted text in Markdown

When an IME starts composition with no printable keydown, the editor can display one paragraph while `getMarkdown()` still returns two. Undo can then put the uncommitted phonetic spelling into the document.

## Environment and scope

Reproduced on Windows in desktop Chromium 156.0.8078.4 with the unmodified [Muya package at b354187](https://github.com/marktext/marktext/tree/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya) and its default options. [MarkText's tab editor](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/desktop/src/renderer/src/components/editorWithTabs/editor.vue#L1815) uses this editor. This affects replacing an existing selection while writing with an IME and then exporting the document. The Electron shell was not exercised.

## Reproduction

1. Mount a plain Muya instance in an empty div with the following two paragraphs. Do not register any host input handlers.

   ```js
   const editor = new Muya(document.querySelector('#editor'), {
       markdown: '甲乙丙\n\n丁戊己\n',
   });
   editor.init();
   window.muya = editor;
   ```

2. Place the caret after 甲 and extend the selection through 丁. Start composing `hao` and commit 好. This Playwright sequence reproduces the event order independently of the installed keyboard.

   ```js
   await page.keyboard.press('ArrowRight');
   await page.keyboard.press('Shift+ArrowDown');
   const cdp = await page.context().newCDPSession(page);
   await cdp.send('Input.imeSetComposition', { text: 'hao', selectionStart: 3, selectionEnd: 3 });
   await cdp.send('Input.insertText', { text: '好' });
   ```

3. Call `muya.flush()`, compare `muya.domNode.innerText` with `muya.getMarkdown()`, then repeat after `muya.undo()`.

## Expected and observed

| Action | Expected Markdown | Visible text | Actual Markdown |
| --- | --- | --- | --- |
| Commit | `甲好戊己\n` | `甲好戊己` | `甲好戊己\n\n丁戊己\n` |
| Undo once | `甲乙丙\n\n丁戊己\n` | `甲hao戊己` | `甲hao戊己\n\n丁戊己\n` |

[PR #5536](https://github.com/marktext/marktext/pull/5536) addressed modifier edits from [#5415](https://github.com/marktext/marktext/issues/5415). Here there is no printable keydown and `beforeinput` for `insertCompositionText` is not cancelable. The [clipboard handlers](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/clipboard/index.ts) leave the selection intact. The [editor](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/editor/index.ts) skips the block's composition-start handler while the selection spans blocks. Chromium then removes the second paragraph from the DOM while Muya retains it.

A local fix applies the existing cross-block cut at composition start and groups it with the committed text for undo. The same failure was observed with Gboard Pinyin and Android WebView on an Android 15 emulator. Other hosts using the same core could encounter this event sequence. Native iOS and HarmonyOS behavior is unverified.
