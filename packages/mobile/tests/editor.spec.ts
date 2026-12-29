import { expect, type Page } from '@playwright/test'
import { connect, open, origin, test } from './host'

test('the packaged editor loads and renders the same offline sample', async ({ page }) => {
  await page.goto(origin + '/index.html?demo')
  await expect(page.getByRole('textbox')).toContainText('雨后散步')
  await expect(page.getByRole('textbox')).toContainText('下一段')
})

test('untouched text is handed off verbatim, and close needs a settled snapshot', async ({ page }) => {
  const markdown = '标题\r\n===\r\n\r\n|甲|乙|\r\n|-|-|\r\n|春|夏|'
  const host = await open(page, markdown)
  const early = await host.evaluate(h => h.request('close', { revision: 0 }))
  expect(early).toMatchObject({ code: 'STALE_REVISION' })
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown, revision: 0 })
  expect(await host.evaluate(h => h.request('close', { revision: 0 }))).toMatchObject({ type: 'result' })
  const next = await connect(page)
  expect(await next.evaluate(h => {
    h.request('open', { markdown: '' })
    return h.request('snapshot')
  })).toMatchObject({ markdown: '', revision: 0 })
})

test('hardware undo and redo use the same history as the toolbar, including the imported spelling', async ({ page }) => {
  const markdown = '开头\r\n\r\n\r\n|甲|乙|\r\n|-|-|\r\n|春|夏|'
  const host = await open(page, markdown)
  await host.evaluate(h => h.command('focus'))
  await page.keyboard.type('abc')
  const typed = await host.evaluate(h => h.request('snapshot'))
  expect(typed?.markdown).toContain('abc开头')
  await page.keyboard.press('Control+z')
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown })
  await page.keyboard.press('Control+Shift+z')
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown: typed!.markdown })
  await host.evaluate(h => h.command('undo'))
  await page.keyboard.press('Control+y')
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown: typed!.markdown })
})

function readCaret(page: Page) {
  return page.evaluate(() => {
    const selection = getSelection()!
    const node = selection.focusNode!
    const rect = (node instanceof Element ? node : selection.getRangeAt(0)).getBoundingClientRect()
    const visible = selection.isCollapsed && rect.height > 0 && rect.top >= 0 && rect.bottom <= window.innerHeight
    return { text: node.textContent, top: rect.top, visible, spaceBelow: window.innerHeight - rect.bottom }
  })
}

test('the blank line after a trailing soft break stays visible when the keyboard opens', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 240 })
  const host = await open(page, '窗边的春天\n\n'.repeat(35) + '末行')
  await host.evaluate(h => {
    h.command('style', { fontSize: 28, lineHeight: 1.8 })
    h.command('focus')
  })
  await page.evaluate(() => document.fonts.ready)
  await page.keyboard.press('Control+End')
  await host.evaluate(h => h.command('softBreak'))
  // Chromium can return no Range rect at all. Measure the actual empty line.
  const line = page.locator('.mu-soft-line-break').last()
  await expect(line).toBeInViewport({ ratio: 1 })
  await page.setViewportSize({ width: 320, height: 157 })
  await expect(line).toBeInViewport({ ratio: 1 })
  // A 25.6px line can measure just under its CSS height in Chromium.
  await host.evaluate(h => h.command('style', { fontSize: 16, lineHeight: 1.6 }))
  await page.keyboard.press('ArrowUp')
  expect(await page.evaluate(() => getSelection()?.focusNode?.textContent)).toBe('末行')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.insertText('春')
  expect((await host.evaluate(h => h.request('snapshot')))?.markdown).toMatch(/末行\n春\n$/)
})

test('a late keyboard scroll is corrected unless the user takes over scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 609 })
  await page.goto(origin + '/index.html')
  const host = await connect(page)
  await host.evaluate(h => {
    h.request('open', { markdown: '窗边的春天\n\n'.repeat(30) })
    h.command('focus')
  })
  await page.evaluate(() => document.fonts.ready)
  const paragraph = page.locator('p').nth(10)
  await paragraph.click()
  await expect.poll(async () => (await readCaret(page)).top).toBeGreaterThan(334)
  for (const manual of [false, true]) {
    const height = manual ? 286 : 334
    await page.evaluate(manual => {
      const target = window.visualViewport ?? window
      target.addEventListener('resize', () => {
        window.setTimeout(() => {
          // A WebView may adjust scroll again after its last viewport resize.
          if (manual) document.dispatchEvent(new WheelEvent('wheel', { bubbles: true }))
          window.scrollBy(0, -80)
          document.body.dataset.displaced = String(manual)
        }, 90)
      }, { once: true })
    }, manual)
    await page.setViewportSize({ width: 360, height })
    await expect(page.locator('body')).toHaveAttribute('data-displaced', String(manual))
    if (manual) {
      // Wait beyond the final correction, which must have been cancelled.
      await page.waitForTimeout(240)
      expect((await readCaret(page)).visible).toBe(false)
    } else {
      await expect.poll(async () => (await readCaret(page)).spaceBelow).toBeGreaterThan(15)
    }
  }
})

test('a shrinking viewport reveals the caret before the next keystroke', async ({ page }) => {
  await page.goto(origin + '/index.html')
  const host = await connect(page)
  await host.evaluate(h => {
    h.request('open', { markdown: '段落\n\n'.repeat(400) + '末行' })
    h.request('command', { command: 'focus' })
  })
  await page.evaluate(() => document.fonts.ready)
  await page.keyboard.press('Control+End')
  const caret = () => readCaret(page)
  await expect.poll(async () => (await caret()).text).toBe('末行')
  expect((await caret()).top).toBeGreaterThan(372)
  // A scroll that still leaves the caret visible must not disable resize handling.
  await page.evaluate(() => document.dispatchEvent(new WheelEvent('wheel', { bubbles: true })))
  await page.setViewportSize({ width: 390, height: 372 })
  // WebKit can report the new height before it delivers the first resize frame.
  await page.evaluate(() => new Promise<number>(resolve => requestAnimationFrame(resolve)))
  await expect.poll(caret).toMatchObject({ text: '末行', visible: true })
  await page.keyboard.press('Enter')
  await expect.poll(caret).toMatchObject({ text: '', visible: true })
})

test('shrinking the viewport after scrolling away does not jump to the offscreen caret', async ({ page }) => {
  const host = await open(page, '上文\n\n'.repeat(60) + '末行')
  await host.evaluate(h => h.command('focus'))
  await page.keyboard.press('Control+End')
  await expect.poll(() => readCaret(page)).toMatchObject({ text: '末行', visible: true })
  await page.evaluate(() => {
    document.dispatchEvent(new WheelEvent('wheel', { bubbles: true }))
    window.scrollTo(0, 50)
  })
  await expect.poll(async () => (await readCaret(page)).visible).toBe(false)
  await page.setViewportSize({ width: 390, height: 320 })
  await page.evaluate(() => new Promise<number>(resolve => requestAnimationFrame(resolve)))
  // Both the resize frame and the delayed IME correction should leave the reader here.
  await page.waitForTimeout(240)
  expect(await page.evaluate(() => window.scrollY)).toBeCloseTo(50, 0)
  await page.keyboard.insertText('。')
  await expect.poll(() => readCaret(page)).toMatchObject({ text: '末行。', visible: true })
})

test('a shrinking source viewport follows the visible caret and respects manual scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const markdown = '桥边散步\n'.repeat(19) + '这里\n' + '沿河走\n'.repeat(70)
  const host = await open(page, markdown)
  await host.evaluate(h => {
    h.command('mode', { mode: 'source' })
    const node = document.querySelector('textarea')!
    const at = node.value.indexOf('这里')
    node.setSelectionRange(at, at)
    node.scrollTop = 0
    // Some hosts report the same keyboard size twice before the next paint.
    const viewport = window.visualViewport ?? window
    viewport.addEventListener('resize', () => viewport.dispatchEvent(new Event('resize')), { once: true })
  })
  const source = page.locator('textarea')
  await page.setViewportSize({ width: 360, height: 260 })
  await expect.poll(() => source.evaluate(node => {
    const css = getComputedStyle(node)
    const line = parseFloat(css.lineHeight)
    const y = parseFloat(css.paddingTop) + 20 * line - node.scrollTop
    return y >= line && y <= node.clientHeight - 20
  })).toBe(true)
  await source.evaluate(node => {
    node.dispatchEvent(new WheelEvent('wheel', { bubbles: true }))
    node.scrollTop = 1100
  })
  await page.setViewportSize({ width: 360, height: 200 })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  expect(await source.evaluate(node => node.scrollTop)).toBe(1100)
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown, revision: 0 })
})

test('long paste, undo and redo keep the insertion point in view', async ({ page }) => {
  await page.goto(origin + '/index.html')
  const host = await connect(page)
  await host.evaluate(h => {
    // Content below the insertion point lets undo leave the caret above the viewport.
    h.request('open', { markdown: '起始\n\n' + '原文\n\n'.repeat(35) })
    h.request('command', { command: 'focus' })
  })
  await page.keyboard.press('End')
  await page.getByRole('textbox').evaluate(editor => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', '粘贴文本\n\n'.repeat(32) + '新末行')
    editor.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }))
  })
  const caret = () => readCaret(page)
  await expect.poll(caret).toMatchObject({ text: '新末行', visible: true })
  // A floating IME preedit strip can cover the last 20 CSS pixels without a resize.
  await expect.poll(async () => (await caret()).spaceBelow).toBeGreaterThanOrEqual(20)
  await host.evaluate(h => h.request('command', { command: 'undo' }))
  await expect.poll(caret).toMatchObject({ text: '起始', visible: true })
  await host.evaluate(h => h.request('command', { command: 'redo' }))
  await expect.poll(caret).toMatchObject({ text: '新末行', visible: true })
})

test('recover committed edits without accepting stale closes or old messages', async ({ page }) => {
  await page.goto(origin + '/index.html')
  const first = await connect(page)
  const id = await first.evaluate(h => h.instanceId)
  const original = '春天🌱'
  await first.evaluate((h, markdown) => {
    h.request('open', { markdown })
    h.request('command', { command: 'focus' })
  }, original)
  await page.keyboard.press('End')
  await page.keyboard.insertText('你好')
  const edited = await first.evaluate(h => h.request('snapshot'))
  expect(edited).toMatchObject({ markdown: '春天🌱你好\n', pendingComposition: false })
  await first.evaluate(h => h.request('command', { command: 'undo' }))
  expect(await first.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown: original, pendingComposition: false })
  await first.evaluate(h => h.request('command', { command: 'redo' }))
  const stale = await first.evaluate((h, revision) => h.request('close', { revision }), edited!.revision)
  expect(stale).toMatchObject({ code: 'STALE_REVISION' })

  const saved = await first.evaluate(h => h.request('snapshot'))
  expect(saved!.markdown).toBe(edited!.markdown)
  const closed = await first.evaluate((h, revision) => h.request('close', { revision }), saved!.revision)
  expect(closed).toMatchObject({ type: 'result' })
  expect(await first.evaluate(h => h.connected())).toBe(false)

  const next = await connect(page)
  const old = await next.evaluate((h, instanceId) => h.request('open', { instanceId, markdown: 'stale' }), id)
  expect(old).toBeUndefined()
  await next.evaluate((h, markdown) => h.request('open', { markdown }), saved!.markdown)
  expect(await next.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown: saved!.markdown, revision: 0 })
})

test('composition blocks handoff until the committed text is available', async ({ page, browserName }) => {
  await page.goto(origin + '/index.html')
  const host = await connect(page)
  await host.evaluate(h => {
    h.request('open', { markdown: '输入' })
    h.request('command', { command: 'focus' })
  })
  await page.keyboard.press('End')
  const editor = page.getByRole('textbox')
  // Native event dispatch can run microtasks between capture and the editor's handler.
  const ime = browserName === 'chromium' ? await page.context().newCDPSession(page) : undefined
  if (ime) await ime.send('Input.imeSetComposition', { text: 'hao', selectionStart: 3, selectionEnd: 3 })
  else await editor.dispatchEvent('compositionstart')
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ pendingComposition: true })
  const handoff = await host.evaluate(h => [
    h.command('blur'), h.command('mode', { mode: 'read' }), h.command('mode', { mode: 'source' }),
    h.request('close', { revision: 0 }),
  ])
  for (const result of handoff) expect(result).toMatchObject({ code: 'COMPOSITION_PENDING' })
  await expect(editor).toBeFocused()
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({
    markdown: '输入', revision: 0, pendingComposition: true,
  })
  if (ime) await ime.send('Input.insertText', { text: '好' })
  else await editor.dispatchEvent('compositionend')
  const saved = await host.evaluate(h => h.request('snapshot'))
  // WebKit's synthetic cancellation leaves revision zero, including the original line ending.
  expect(saved).toMatchObject({ markdown: ime ? '输入好\n' : '输入', pendingComposition: false })
  expect(await host.evaluate(h => h.firstSettledChange())).toMatchObject({ revision: saved!.revision })
})

test('cross-block IME replacement protects the range from early handoff', async ({ page, browserName }) => {
  await page.goto(origin + '/index.html')
  const host = await connect(page)
  const original = '甲乙丙\n\n丁戊己\n'
  await host.evaluate((h, markdown) => {
    h.request('open', { markdown })
    h.request('command', { command: 'focus' })
  }, original)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Shift+ArrowDown')
  expect(await page.evaluate(() => getSelection()!.toString())).toBe('乙丙\n\n丁')

  const editor = page.getByRole('textbox')
  const ime = browserName === 'chromium' ? await page.context().newCDPSession(page) : undefined
  if (ime) {
    await ime.send('Input.imeSetComposition', { text: 'hao', selectionStart: 3, selectionEnd: 3 })
  } else {
    // WebKit collapses the range before compositionstart even if this event is cancelled.
    const prevented = await editor.evaluate(el => !el.dispatchEvent(new InputEvent('beforeinput', {
      inputType: 'deleteByComposition', bubbles: true, cancelable: true, isComposing: true,
    })))
    expect(prevented).toBe(true)
    await page.evaluate(() => getSelection()!.collapseToEnd())
  }
  const pending = await host.evaluate(h => h.request('snapshot'))
  expect(pending).toMatchObject({ pendingComposition: true })
  expect(await host.evaluate(h => h.firstSettledChange())).toBeUndefined()
  expect(await host.evaluate((h, revision) => h.request('close', { revision }), pending!.revision))
    .toMatchObject({ code: 'COMPOSITION_PENDING' })
  if (!ime) await editor.dispatchEvent('compositionstart')
  await page.clock.setFixedTime(new Date(Date.now() + 5_000))
  if (ime) {
    await ime.send('Input.insertText', { text: '好' })
  } else {
    await page.keyboard.insertText('好')
    await editor.dispatchEvent('compositionend', { data: '好' })
  }
  const saved = await host.evaluate(h => h.request('snapshot'))
  expect(saved).toMatchObject({ pendingComposition: false, markdown: '甲好戊己\n' })
  expect(await host.evaluate(h => h.firstSettledChange())).toMatchObject({ revision: saved!.revision })
  await host.evaluate(h => h.request('command', { command: 'undo' }))
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown: original })
  expect(await page.evaluate(() => getSelection()!.toString())).toBe('乙丙\n\n丁')
})

test('an IME commit belongs to its original paragraph after the caret moves', async ({ page }) => {
  await page.goto(origin + '/index.html')
  const host = await connect(page)
  await host.evaluate(h => {
    h.request('open', { markdown: '原文\n\n下段\n' })
    h.request('command', { command: 'focus' })
  })
  await page.keyboard.press('End')
  const editor = page.getByRole('textbox')
  await editor.dispatchEvent('compositionstart')
  await editor.evaluate(root => {
    const [first, second] = root.querySelectorAll('p .mu-content')
    first.textContent = '原文中文'
    getSelection()!.collapse(document.createTreeWalker(second, NodeFilter.SHOW_TEXT).nextNode(), 1)
  })
  await editor.dispatchEvent('compositionend', { data: '中文' })
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({
    markdown: '原文中文\n\n下段\n', pendingComposition: false,
  })
  await page.keyboard.insertText('一')
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown: '原文中文\n\n下一段\n' })
  await host.evaluate(h => h.request('command', { command: 'undo' }))
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown: '原文中文\n\n下段\n' })
  await host.evaluate(h => h.request('command', { command: 'undo' }))
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown: '原文\n\n下段\n' })
})

test('IME updates after a soft break keep the newline and the original trailing spaces', async ({ page, browserName }) => {
  const original = '末行  '
  const host = await open(page, original)
  await host.evaluate(h => h.command('focus'))
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await host.evaluate(h => h.command('softBreak'))
  if (browserName === 'chromium') {
    const ime = await page.context().newCDPSession(page)
    for (const text of ['h', 'ha', 'hao'])
      await ime.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
    await ime.send('Input.insertText', { text: '好' })
  } else {
    const editor = page.getByRole('textbox')
    await editor.dispatchEvent('compositionstart')
    await page.keyboard.insertText('好')
    await editor.dispatchEvent('compositionend', { data: '好' })
  }
  const versions = await host.evaluate(h => {
    const snapshot = () => h.request('snapshot')?.markdown
    const committed = snapshot()
    h.command('undo')
    const split = snapshot()
    h.command('undo')
    return [committed, split, snapshot()]
  })
  expect(versions).toEqual(['末行\n好  \n', '末行\n  \n', original])
})

test('an IME can replace the placeholder in an empty table cell', async ({ page }) => {
  await page.goto(origin + '/index.html')
  const host = await connect(page)
  await host.evaluate(h => {
    h.request('open', { markdown: '|     | 乙  |\n| --- | --- |\n| 丙  | 丁  |\n' })
    h.request('command', { command: 'focus' })
  })
  const initial = await host.evaluate(h => h.request('snapshot'))
  const editor = page.getByRole('textbox')
  await editor.dispatchEvent('compositionstart')
  await editor.evaluate(root => {
    const cell = root.querySelector('.mu-table-cell-content')!
    cell.textContent = '甲🌱'
    getSelection()!.collapse(cell.firstChild, 3)
  })
  await editor.dispatchEvent('compositionend', { data: '甲🌱' })
  const saved = await host.evaluate(h => h.request('snapshot'))
  expect(saved!.markdown).toContain('甲🌱')
  expect(saved!.markdown).not.toContain('\u200B')
  await host.evaluate(h => h.request('command', { command: 'undo' }))
  expect((await host.evaluate(h => h.request('snapshot')))!.markdown).toBe(initial!.markdown)
})
