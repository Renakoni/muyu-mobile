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

test('tag formats expose the same toolbar state as Markdown marks and toggle after blur', async ({ page }) => {
  const host = await open(page, '春天🌿\n')
  for (const format of ['mark', 'u', 'sup', 'sub']) {
    const result = await host.evaluate((h, format) => {
      h.command('selectAll')
      h.command('blur')
      h.command('format', { format })
      const active = h.command('state')?.activeFormats
      const formatted = h.request('snapshot')?.markdown
      h.command('format', { format })
      return { active, formatted, restored: h.request('snapshot')?.markdown }
    }, format)
    expect(result).toEqual({
      active: [format],
      formatted: '<' + format + '>春天🌿</' + format + '>\n',
      restored: '春天🌿\n',
    })
  }
  await host.evaluate(h => h.command('undo'))
  await expect(page.locator('.mu-editor sub')).toHaveText('春天🌿')
})

test('front matter is unique and an HTML block stays editable as inert source', async ({ page }) => {
  const host = await open(page, '正文\n')
  const body = '<div>\n<video src="https://media.invalid/clip"></video>\n</div>\n'
  const result = await host.evaluate(h => {
    h.command('paragraph', { block: 'html' })
    const block = h.command('state')?.block
    h.command('insertText', { text: '<video src="https://media.invalid/clip"></video>' })
    h.command('paragraph', { block: 'front-matter' })
    h.command('insertText', { text: 'title: 春日' })
    h.command('paragraph', { block: 'front-matter' })
    return { block, header: h.command('state')?.block, snapshot: h.request('snapshot')?.markdown }
  })
  expect(result).toEqual({ block: 'html', header: 'front-matter', snapshot: '---\ntitle: 春日\n---\n\n正文\n\n' + body })
  await expect(page.locator('video')).toHaveCount(0)
  await host.evaluate(h => { h.command('undo'); h.command('undo') })
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown: '正文\n\n' + body })
  await host.evaluate(h => h.command('mode', { mode: 'read' }))
  await expect(page.locator('video')).toHaveCount(0)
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

test('task controls belong to the current document and follow read-only mode after undo', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const host = await open(page, '- [ ] 春游\n')
  const task = page.getByRole('checkbox')
  const old = await task.elementHandle()
  await task.click()
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown: '- [x] 春游\n' })
  await host.evaluate(h => h.command('mode', { mode: 'source' }))
  await page.locator('textarea').fill('新稿')
  await host.evaluate(h => h.command('mode', { mode: 'edit' }))
  await old!.evaluate((node: HTMLElement) => node.click())
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown: '新稿' })
  expect(errors).toEqual([])
  await host.evaluate(h => { h.command('undo'); h.command('mode', { mode: 'read' }) })
  await expect(task).toBeDisabled()
  const box = (await task.boundingBox())!
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
  await expect(task).toBeChecked()
  await host.evaluate(h => h.command('mode', { mode: 'edit' }))
  await task.click()
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown: '- [ ] 春游\n' })
})

test('task controls use their own text and the gutter next to it', async ({ page }) => {
  const host = await open(page, '- [ ] 春游\n    - [ ] 带伞\n- [ ] 午餐\n')
  const tasks = page.getByRole('checkbox')
  await expect(tasks.nth(0)).toHaveAccessibleName('春游')
  await expect(tasks.nth(1)).toHaveAccessibleName('带伞')
  const label = page.getByText('午餐', { exact: true })
  const line = (await label.boundingBox())!
  // The finger is in the marker gutter, just outside the painted circle.
  await page.touchscreen.tap(line.x - 4, line.y + line.height / 2)
  await expect(tasks.nth(2)).toBeChecked()
  await expect(tasks.nth(1)).not.toBeChecked()
  await host.evaluate(h => h.command('insertText', { text: '准备' }))
  await expect(tasks.nth(2)).toHaveAccessibleName('准备午餐')
  await host.evaluate(h => h.command('undo'))
  await expect(tasks.nth(2)).toHaveAccessibleName('午餐')
  // Converting the first paragraph replaces the node referenced by the checkbox.
  await host.evaluate(h => h.command('paragraph', { block: 'heading 1' }))
  await expect(tasks.nth(2)).toHaveAccessibleName('# 午餐')
  await host.evaluate(h => h.command('undo'))
  await expect(tasks.nth(2)).toHaveAccessibleName('午餐')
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
