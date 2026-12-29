import { expect } from '@playwright/test'
import { connect, origin, test } from './host'

const markdown = '开头\n\n' + '中间段落\n\n'.repeat(500) + '## **末节**\n\n最后一行\n'

test('first edit, outline and export include the unmounted tail, then search and jump reach it', async ({ page }) => {
  await page.goto(origin + '/index.html')
  const host = await connect(page)
  const result = await host.evaluate(async (h, markdown) => {
    h.request('open', { markdown })
    h.command('insertText', { text: '改' })
    const snapshot = h.request('snapshot')!
    const outline = () => h.command('outline')?.items as { id: string, text: string }[]
    const items = outline()
    const copy = h.export(snapshot.revision as number)
    const obsolete = h.commandAsync('search', { query: '中间段落' })
    const active = h.commandAsync('search', { query: '最后一行' })
    const tailPending = !document.querySelector('h2')
    const [match, stale] = await Promise.all([active, obsolete])
    h.command('search', { query: '' })
    const jump = h.command('jump', { id: items[0].id })
    return { tailPending, snapshot, items, copy: await copy, match, stale, jump, mounted: outline() }
  }, markdown)
  expect(result.tailPending).toBe(true)
  expect(result.snapshot).toMatchObject({ revision: 1, markdown: '改' + markdown })
  expect(result.copy.markdown).toBe(result.snapshot.markdown)
  expect(result.items).toMatchObject([{ text: '末节' }])
  expect(result.mounted).toEqual(result.items)
  expect(result.stale).toMatchObject({ code: 'STALE_SEARCH' })
  expect(result.match).toMatchObject({ count: 1 })
  expect(result.jump).toMatchObject({ type: 'result' })
  await expect(page.locator('h2')).toBeInViewport()
  const undo = await host.evaluate(h => {
    h.command('undo')
    return h.request('snapshot')
  })
  expect(undo?.markdown).toBe(markdown)
})

test('a prefix insertion shifts a pending outline target without forcing the rest into view', async ({ page }) => {
  await page.goto(origin + '/index.html')
  const host = await connect(page)
  const result = await host.evaluate(h => {
    const section = '正文\n\n'.repeat(300) + '同名章节\n====\n\n'
    const original = section.repeat(2) + '尾段'
    h.request('open', { markdown: original })
    const outline = () => h.command('outline')?.items as { id: string }[]
    const [first, last] = outline()
    h.command('table', { action: 'create', rows: 2, columns: 2 })
    const jump = h.command('jump', { id: first.id })
    const visible = document.querySelectorAll('h1').length
    const pending = outline()[1].id
    h.command('undo')
    return { first, last, jump, visible, pending, snapshot: h.request('snapshot'), original }
  })
  expect(result.jump).toMatchObject({ type: 'result' })
  expect(result.visible).toBe(1)
  expect(result.pending).toBe(result.last.id)
  expect(result.first.id).not.toBe(result.last.id)
  expect(result.snapshot).toMatchObject({ revision: 2, markdown: result.original })
  await expect(page.locator('h1')).toHaveCount(2)
})

test('select all during loading covers the full document and undo restores its tail once', async ({ page }) => {
  await page.goto(origin + '/index.html')
  const host = await connect(page)
  const result = await host.evaluate(async (h, markdown) => {
    h.request('open', { markdown })
    const search = h.commandAsync('search', { query: '最后一行' })
    h.command('selectAll')
    h.command('insertText', { text: '替换' })
    const replaced = h.request('snapshot')
    h.command('undo')
    return [replaced, h.request('snapshot'), await search]
  }, markdown)
  expect(result[0]?.markdown).toBe('替换\n')
  expect(result[1]?.markdown).toBe(markdown)
  expect(result[2]?.code).toBe('STALE_REVISION')
  await expect(page.locator('h2')).toHaveCount(1)
})

test('leaving source mode with new text cancels the old document’s scheduled blocks', async ({ page }) => {
  await page.goto(origin + '/index.html')
  const host = await connect(page)
  const result = await host.evaluate(async (h, markdown) => {
    h.request('open', { markdown })
    const search = h.commandAsync('search', { query: '最后一行' })
    h.command('mode', { mode: 'source' })
    h.command('selectAll')
    h.command('insertText', { text: '全新文稿' })
    h.command('mode', { mode: 'edit' })
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return [h.request('snapshot'), h.command('outline'), await search]
  }, markdown)
  expect(result[0]?.markdown).toBe('全新文稿')
  expect(result[1]?.items).toEqual([])
  expect(result[2]?.code).toBe('STALE_SEARCH')
  await expect(page.locator('.mu-container > *')).toHaveCount(1)
})
