import { expect } from '@playwright/test'
import { connect, open, test } from './host'

test('reading and source preserve an unmodified document and invalidate old toolbar tokens', async ({ page }) => {
  const original = '# 春天\r\n> 窗外\r\n\r\n|甲|乙|\r\n|-|-|\r\n|春|夏|'
  const host = await open(page, original)
  const read = await host.evaluate(h => {
    h.command('focus')
    const token = h.command('state')!.selectionToken
    return {
      token,
      reply: h.command('mode', { mode: 'read' }),
      state: h.command('state'),
      edit: h.command('insertText', { text: '秋' }),
    }
  })
  expect(read.reply).toMatchObject({ type: 'result' })
  expect(read.state).toMatchObject({ mode: 'read', focused: false, revision: 0, canUndo: false })
  expect(read.edit).toMatchObject({ code: 'READ_ONLY' })
  await expect(page.locator('.mu-editor')).toHaveAttribute('contenteditable', 'false')
  await host.evaluate(h => h.command('mode', { mode: 'source' }))
  const source = page.locator('textarea')
  await expect(source).toHaveValue(original.replaceAll('\r\n', '\n'))
  await host.evaluate(h => h.command('style', { fontSize: 22, lineHeight: 2, dark: true }))
  await expect(source).toHaveCSS('font-size', '22px')
  await expect(source).toHaveCSS('line-height', '44px')
  const result = await host.evaluate((h, selectionToken) => {
    h.command('mode', { mode: 'edit' })
    return [
      h.command('insertText', { selectionToken, text: '旧选区' }),
      h.command('state'), h.request('snapshot'),
    ]
  }, read.token)
  expect(result[0]).toMatchObject({ code: 'STALE_SELECTION' })
  expect(result[1]).toMatchObject({ mode: 'edit', canUndo: false })
  expect(result[2]).toMatchObject({ markdown: original, revision: 0 })
  expect(await host.evaluate(h => h.messages.filter(m => m.type === 'changed'))).toEqual([])
  await expect(source).toHaveCount(0)
})

test('source mode follows the active occurrence across original blank lines and CRLF', async ({ page }) => {
  const original = '\r\n\r\n# 标题\r\n' + '重复段落🌱\r\n\r\n\r\n'.repeat(45) + '重复段落🌱'
  const host = await open(page, original)
  await host.evaluate(h => h.command('focus'))
  await page.keyboard.press('Control+End')
  await host.evaluate(h => h.command('mode', { mode: 'source' }))
  const source = page.locator('textarea')
  const state = await source.evaluate((node: HTMLTextAreaElement) => ({
    atEnd: node.selectionStart === node.value.length && node.selectionEnd === node.value.length,
    visible: node.scrollHeight - parseFloat(getComputedStyle(node).paddingBottom) <= node.scrollTop + node.clientHeight + 1,
  }))
  expect(state).toEqual({ atEnd: true, visible: true })
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown: original, revision: 0 })
  await page.keyboard.insertText('！')
  await host.evaluate(h => h.command('mode', { mode: 'edit' }))
  await expect(page.locator('p').last()).toHaveText('重复段落🌱！')
})

test('cancelling composition and undoing a source insertion preserve mixed line endings', async ({ page }) => {
  const original = '春\r\n夏\n秋\r冬'
  const host = await open(page, original)
  await host.evaluate(h => h.command('mode', { mode: 'source' }))
  const source = page.locator('textarea')
  await source.dispatchEvent('compositionstart')
  await source.dispatchEvent('compositionend')
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown: original, revision: 0 })
  const result = await host.evaluate(h => {
    h.command('insertText', { text: '🌱' })
    const inserted = h.request('snapshot')
    h.command('undo')
    return [inserted, h.request('snapshot'), h.command('state')]
  })
  expect(result[0]).toMatchObject({ markdown: '🌱春\n夏\n秋\n冬' })
  expect(result[1]).toMatchObject({ markdown: original })
  expect(result[2]).toMatchObject({ canRedo: true })
})

test('source edits form one undo boundary and the next surface keeps the sampled revision', async ({ page }) => {
  const host = await open(page, '春天\n')
  const start = await host.evaluate(h => {
    h.command('focus')
    h.command('selectAll')
    h.command('mode', { mode: 'source' })
    return h.command('state')
  })
  expect(start).toMatchObject({ mode: 'source', selection: 'text' })
  const source = page.locator('textarea')
  await source.fill('# 首页\n> 窗外')
  await source.press('End')
  await page.keyboard.insertText('🌱')
  const sample = await host.evaluate(h => h.request('snapshot'))
  expect(sample).toMatchObject({ markdown: '# 首页\n> 窗外🌱', pendingComposition: false })
  expect(sample!.revision).toBeGreaterThan(0)
  const back = await host.evaluate(h => {
    h.command('mode', { mode: 'edit' })
    return [h.request('snapshot'), h.command('state')]
  })
  expect(back[0]).toMatchObject({ markdown: sample!.markdown, revision: sample!.revision })
  expect(back[1]).toMatchObject({ mode: 'edit', canUndo: true })
  await expect(page.locator('blockquote')).toContainText('窗外🌱')
  await host.evaluate(h => h.command('insertText', { text: '！' }))
  await expect(page.locator('blockquote')).toContainText('窗外🌱！')
  const undo = await host.evaluate(h => {
    h.command('undo')
    h.command('undo')
    const restored = [h.request('snapshot'), h.command('state')]
    h.command('redo')
    return restored
  })
  expect(undo[0]).toMatchObject({ markdown: '春天\n' })
  expect(undo[1]).toMatchObject({ selection: 'text', canUndo: false, canRedo: true })
  await expect(page.locator('blockquote')).toContainText('窗外🌱')
})

test('undo and redo preserve the exact input and source revision even when the blocks are identical', async ({ page }) => {
  const original = '春天\r\n\r\n|甲|乙|\r\n|-|-|\r\n|春|夏|'
  const host = await open(page, original)
  const source = page.locator('textarea')
  await host.evaluate(h => h.command('mode', { mode: 'source' }))
  const spaced = original.replaceAll('\r\n', '\n').replace('春天\n', '春天\n\n')
  await source.fill(spaced)
  const afterSpacing = await host.evaluate(h => {
    h.command('mode', { mode: 'edit' })
    return h.command('state')
  })
  expect(afterSpacing).toMatchObject({ canUndo: true })
  await host.evaluate(h => h.command('mode', { mode: 'source' }))
  const edited = spaced.replace('春天', '# 春天🌱')
  await source.fill(edited)
  const result = await host.evaluate(h => {
    h.command('mode', { mode: 'edit' })
    const steps = [h.request('snapshot')]
    for (const command of ['undo', 'undo', 'redo', 'redo']) {
      h.command(command)
      steps.push(h.request('snapshot'))
    }
    return steps
  })
  expect(result.map(r => r?.markdown)).toEqual([edited, spaced, original, spaced, edited])
  expect(new Set(result.map(r => r?.revision)).size).toBe(result.length)
  await expect(page.locator('h1')).toContainText('春天🌱')
  await host.evaluate(h => h.command('mode', { mode: 'source' }))
  await expect(source).toHaveValue(edited)
})

test('source composition blocks handoff and detached input cannot edit a later document', async ({ page }) => {
  const host = await open(page, '守')
  await host.evaluate(h => h.command('mode', { mode: 'source' }))
  const old = await page.locator('textarea').elementHandle({ timeout: 2500 })
  await old!.evaluate(node => {
    node.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    ;(node as HTMLTextAreaElement).value = '守护'
    node.dispatchEvent(new InputEvent('input', { isComposing: true, bubbles: true }))
  })
  const during = await host.evaluate(h => [
    h.request('snapshot'), h.command('mode', { mode: 'read' }), h.request('close', { revision: 0 }),
  ])
  expect(during[0]).toMatchObject({ pendingComposition: true })
  expect(during[1]).toMatchObject({ code: 'COMPOSITION_PENDING' })
  expect(during[2]).toMatchObject({ code: 'COMPOSITION_PENDING' })
  await old!.dispatchEvent('compositionend', { data: '护' })
  const sample = await host.evaluate(h => h.request('snapshot'))
  expect(sample).toMatchObject({ markdown: '守护', pendingComposition: false })
  await host.evaluate((h, revision) => h.request('close', { revision }), sample!.revision)
  const next = await connect(page)
  await next.evaluate(h => h.request('open', { markdown: '新稿' }))
  const length = await host.evaluate(h => h.messages.length)
  await old!.evaluate(node => {
    ;(node as HTMLTextAreaElement).value = '旧稿迟到'
    node.dispatchEvent(new InputEvent('input', { bubbles: true }))
  })
  expect(await host.evaluate(h => h.messages.length)).toBe(length)
  expect(await next.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown: '新稿', revision: 0 })
})
