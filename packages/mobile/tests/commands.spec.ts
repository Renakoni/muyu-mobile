import { expect } from '@playwright/test'
import { open, test } from './host'

test('a delayed toolbar action cannot overwrite a newer selection or a composing word', async ({ page }) => {
  const host = await open(page, '原文\n')
  const original = await host.evaluate(h => {
    h.command('focus')
    h.command('selectAll')
    return h.command('state')
  })
  expect(original).toMatchObject({ mode: 'edit', selection: 'text', canUndo: false, revision: 0 })
  await page.keyboard.press('ArrowRight')
  const rejected = await host.evaluate((h, selectionToken) =>
    h.command('insertText', { selectionToken, text: '过期' }), original!.selectionToken)
  expect(rejected).toMatchObject({ code: 'STALE_SELECTION' })
  const editor = page.getByRole('textbox')
  await editor.dispatchEvent('compositionstart')
  expect(await host.evaluate(h => h.command('format', { format: 'strong' })))
    .toMatchObject({ code: 'COMPOSITION_PENDING' })
  await editor.dispatchEvent('compositionend')
  expect(await host.evaluate(h => h.command('paragraph', { block: 'constructor' })))
    .toMatchObject({ code: 'INVALID_ARGUMENT' })
  expect(await host.evaluate(h => h.command('destroy'))).toMatchObject({ code: 'UNSUPPORTED_COMMAND' })
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ revision: 0, markdown: '原文\n' })
})

test('native formatting follows the selection, updates the toolbar and undoes in steps', async ({ page }) => {
  const host = await open(page, '春天\n')
  const changes = await host.evaluate(h => {
    h.command('focus')
    h.command('selectAll')
    const selectionToken = h.command('state')!.selectionToken
    h.command('blur')
    h.command('format', { format: 'strong', selectionToken })
    const formatted = h.request('snapshot')
    h.command('paragraph', { block: 'heading 2' })
    return [formatted, h.request('snapshot')]
  })
  expect(changes[0]).toMatchObject({ markdown: '**春天**\n' })
  expect(changes[1]).toMatchObject({ markdown: '## **春天**\n' })
  await expect.poll(() => host.evaluate(h => h.messages.filter(m => m.type === 'state').at(-1)))
    .toMatchObject({ canUndo: true, canRedo: false, block: 'heading 2', activeFormats: ['strong'] })
  const history = await host.evaluate(h => {
    h.command('undo')
    const first = h.request('snapshot')
    h.command('undo')
    return [first, h.request('snapshot'), h.command('state')]
  })
  expect(history[0]).toMatchObject({ markdown: '**春天**\n' })
  expect(history[1]).toMatchObject({ markdown: '春天\n' })
  expect(history[2]).toMatchObject({ canUndo: false, canRedo: true })
})

test('text replacement and a soft break each make a single undo step', async ({ page }) => {
  const host = await open(page, '春天\n\n秋天\n')
  await host.evaluate(h => h.command('focus'))
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Shift+ArrowDown')
  const steps = await host.evaluate(h => {
    h.command('insertText', { text: '夏🌱' })
    const replaced = h.request('snapshot')
    h.command('softBreak')
    const split = h.request('snapshot')
    h.command('undo')
    const rejoined = h.request('snapshot')
    h.command('undo')
    return [replaced, split, rejoined, h.request('snapshot')].map(s => s?.markdown)
  })
  expect(steps).toEqual(['春夏🌱天\n', '春夏🌱\n天\n', '春夏🌱天\n', '春天\n\n秋天\n'])
})

test('table edits keep a live caret across undo and deleting the only table', async ({ page }) => {
  const host = await open(page, '')
  await host.evaluate(h => {
    h.command('focus')
    h.command('table', { action: 'create', rows: 2, columns: 2 })
    h.command('insertText', { text: '甲' })
    h.command('table', { action: 'columnRight' })
    h.command('table', { action: 'alignCenter' })
  })
  await expect(page.locator('tr').first().locator('td')).toHaveCount(3)
  await expect(page.locator('tr').last().locator('td').nth(1)).toHaveAttribute('data-align', 'center')
  await host.evaluate(h => {
    h.command('table', { action: 'rowBelow' })
    h.command('undo')
    h.command('table', { action: 'deleteColumn' })
  })
  await expect(page.locator('tr')).toHaveCount(2)
  await expect(page.locator('tr').first().locator('td')).toHaveCount(2)
  const table = await host.evaluate(h => h.request('snapshot'))
  expect(table!.markdown).toContain('甲')
  await host.evaluate(h => h.command('table', { action: 'deleteTable' }))
  await expect(page.locator('table')).toHaveCount(0)
  await page.keyboard.insertText('另起一段')
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown: '另起一段\n' })
  await host.evaluate(h => { h.command('undo'); h.command('undo') })
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown: table!.markdown })
  expect(await host.evaluate(h => h.command('state'))).toMatchObject({ inTable: true })
})

test('deleting the last column of a nested table leaves its list item editable', async ({ page }) => {
  const host = await open(page, '')
  await host.evaluate(h => {
    h.command('focus')
    h.command('paragraph', { block: 'ul-bullet' })
    h.command('table', { action: 'create', rows: 2, columns: 1 })
  })
  await expect(page.locator('li table')).toHaveCount(1)
  await host.evaluate(h => h.command('table', { action: 'deleteColumn' }))
  await page.keyboard.insertText('保留列表')
  await expect(page.locator('li')).toHaveText('保留列表')
  expect((await host.evaluate(h => h.request('snapshot')))!.markdown).toContain('- 保留列表')
})
