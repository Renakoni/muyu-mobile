# Returning from source mode retains click listeners for removed task items

## Environment

Reproduced with the unmodified [Muya package at b354187](https://github.com/marktext/marktext/tree/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya), built with Node 22.22.2 and loaded in Chromium 156.0.8078.4 on Windows 11 Pro. The [desktop source-mode handoff](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/desktop/src/renderer/src/components/editorWithTabs/editor.vue#L1552) calls the same `replaceContent` method. I tested the package directly without the Electron shell.

## Reproduction

Mount a single Muya editor in a connected element and keep it open. Repeatedly replace a task list with plain text, as when editing the whole document in source mode and returning to the rich editor.

```js
const editor = new Muya(document.body.appendChild(document.createElement('div')), {
  markdown: 'first\n'
})
editor.init()

for (let round = 1; round <= 4; round++) {
  editor.replaceContent('- [ ] task\n'.repeat(700))
  editor.replaceContent('fresh' + round + '\n')
  console.log(editor.eventCenter.events.filter(({ target }) =>
    target instanceof HTMLElement && target.matches('.mu-task-list-checkbox')
  ).length)
}
```

## Expected

After each replacement, the editor displays only a plain paragraph. No removed checkbox should be retained by its event registry.

## Actual

The registry contains 700, 1,400, 2,100 and 2,800 checkbox listeners respectively. Chromium's `Memory.getDOMCounters` reported 53 JavaScript listeners initially and 2,853 after the fourth round, even after explicit garbage collection between rounds.

A separate way to observe the stale handler is to save a reference to a checkbox before the second replacement and call `click()` on it afterwards. Chromium reports `Cannot destructure property 'path' of 'this.parent' as it is null.` The retention occurs without this extra click or any saved element reference.

Each checkbox registers its own handler in the editor-wide event registry. Dropping the containing list during a rebuild bypasses the checkbox's removal method.
