import { expect } from '@playwright/test'
import { open, test } from './host'

test('native search wraps and restores a blurred selection without changing the document', async ({ page }) => {
  const original = '原文\n\nFirst first firstly\n\nFIRST'
  const host = await open(page, original)
  const hits = await host.evaluate(h => {
    h.command('focus')
    h.command('selectAll')
    h.command('blur')
    const results = [
      h.command('search', { query: 'First', wholeWord: true, caseSensitive: true }),
      h.command('search', { query: 'First', wholeWord: true }),
      h.command('find', { direction: 'previous' }),
      h.command('find', { direction: 'next' }),
      h.command('search', { query: '' }),
      h.command('state'),
    ]
    return results
  })
  expect(hits[0]).toMatchObject({ count: 1, index: 0 })
  expect(hits[1]).toMatchObject({ count: 3, index: 0 })
  expect(hits[2]).toMatchObject({ count: 3, index: 2 })
  expect(hits[3]).toMatchObject({ count: 3, index: 0 })
  expect(hits[4]).toMatchObject({ count: 0, index: -1 })
  expect(hits[5]).toMatchObject({ mode: 'edit', revision: 0, focused: false, selection: 'text' })
  await host.evaluate(h => h.command('insertText', { text: '新' }))
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown: '新\n' })
})

test('native find advances through formatted matches after blur and replaces the chosen occurrence', async ({ page }) => {
  const original = '第一处 **春天**\n\n> 第二处 **春天**\n\n第三处 春天\n'
  const host = await open(page, original)
  const results = await host.evaluate(async h => {
    h.command('blur')
    const first = h.command('search', { query: '春天' })
    await new Promise(resolve => requestAnimationFrame(resolve))
    const next = h.command('find', { direction: 'next' })
    const active = h.command('state')
    h.command('replace', { replacement: '初夏' })
    h.command('search', { query: '' })
    const replaced = h.request('snapshot')
    h.command('undo')
    return { first, next, active, replaced, undone: h.request('snapshot') }
  })
  expect(results.first).toMatchObject({ count: 3, index: 0 })
  expect(results.next).toMatchObject({ count: 3, index: 1 })
  expect(results.active).toMatchObject({ focused: false, selection: 'text' })
  expect(results.replaced).toMatchObject({ markdown: original.replace('第二处 **春天**', '第二处 **初夏**') })
  expect(results.undone).toMatchObject({ markdown: original })
})

test('replace all is a single literal edit across blocks and read mode cannot replace', async ({ page }) => {
  const original = '🌱春芽 春芽\n\n> 春芽\n'
  const host = await open(page, original)
  const changes = await host.evaluate(h => {
    const first = h.command('search', { query: '春芽' })
    const one = h.command('replace', { replacement: '夏天' })
    const all = h.command('replace', { replacement: '秋$1', all: true })
    h.command('search', { query: '' })
    const result = h.request('snapshot')
    h.command('undo')
    const undone = h.request('snapshot')
    h.command('undo')
    return [first, one, all, result, undone, h.request('snapshot')]
  })
  expect(changes[0]).toMatchObject({ count: 3, index: 0 })
  expect(changes[1]).toMatchObject({ count: 2, index: 0 })
  expect(changes[2]).toMatchObject({ count: 0, index: -1 })
  expect(changes[3]).toMatchObject({ markdown: '🌱夏天 秋$1\n\n> 秋$1\n' })
  expect(changes[4]).toMatchObject({ markdown: '🌱夏天 春芽\n\n> 春芽\n' })
  expect(changes[5]).toMatchObject({ markdown: original })
  const read = await host.evaluate(h => {
    h.command('mode', { mode: 'read' })
    return [h.command('search', { query: '春芽' }), h.command('replace', { replacement: '冬' })]
  })
  expect(read[0]).toMatchObject({ count: 3 })
  expect(read[1]).toMatchObject({ code: 'READ_ONLY' })
})

test('source search uses source syntax, replaces literal matches and can undo', async ({ page }) => {
  const host = await open(page, '# 甲\n\n# 乙')
  const result = await host.evaluate(h => {
    h.command('mode', { mode: 'source' })
    const first = h.command('search', { query: '# ' })
    const last = h.command('find', { direction: 'next' })
    const all = h.command('replace', { replacement: '## ', all: true })
    h.command('search', { query: '' })
    const replaced = h.request('snapshot')
    h.command('undo')
    return [first, last, all, replaced, h.request('snapshot')]
  })
  expect(result[0]).toMatchObject({ count: 2, index: 0 })
  expect(result[1]).toMatchObject({ count: 2, index: 1 })
  expect(result[2]).toMatchObject({ count: 2 })
  expect(result[3]).toMatchObject({ markdown: '## 甲\n\n## 乙' })
  expect(result[4]).toMatchObject({ markdown: '# 甲\n\n# 乙' })
})

test('source search reveals wrapped text without taking focus and restores the previous scroll', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 300 })
  const markdown = '段首\n\n' + '一场春雨过后，河岸边又多了一排嫩绿的柳树。'.repeat(100) + '段尾'
  const host = await open(page, markdown)
  const hit = await host.evaluate(h => {
    h.command('mode', { mode: 'source' })
    h.command('blur')
    const source = document.querySelector('textarea')!
    source.scrollTop = 150
    h.command('search', { query: '段尾' })
    const bottom = source.scrollHeight - parseFloat(getComputedStyle(source).paddingBottom)
    const visible = bottom <= source.scrollTop + source.clientHeight + 1
    const selected = source.value.slice(source.selectionStart, source.selectionEnd)
    const focused = document.activeElement === source
    h.command('search', { query: '' })
    return { visible, selected, focused, restored: source.scrollTop, revision: h.request('snapshot')!.revision }
  })
  expect(hit).toEqual({ visible: true, selected: '段尾', focused: false, restored: 150, revision: 0 })
})

test('source search and the original selection stay visible after a type size change', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 260 })
  const markdown = '沿河走\n'.repeat(55) + '石桥边\n' + '河岸\n'.repeat(33) + '终点🌱'
  const host = await open(page, markdown)
  const result = await host.evaluate(h => {
    h.command('mode', { mode: 'source' })
    h.command('blur')
    const source = document.querySelector('textarea')!
    const start = source.value.indexOf('石桥')
    source.setSelectionRange(start, start + 2, 'backward')
    const css = getComputedStyle(source)
    const y = () => parseFloat(css.paddingTop) + 56 * parseFloat(css.lineHeight) - source.scrollTop
    source.scrollTop = y() - 115
    h.command('search', { query: '终点🌱' })
    h.command('style', { fontSize: 28, lineHeight: 1.9 })
    const matchBottom = source.scrollHeight - parseFloat(css.paddingBottom) - source.scrollTop
    h.command('search', { query: '' })
    return {
      matchBottom, restored: y(), selected: source.value.slice(source.selectionStart, source.selectionEnd),
      direction: source.selectionDirection, focused: document.activeElement === source,
      revision: h.request('snapshot')!.revision,
    }
  })
  expect(result).toMatchObject({ selected: '石桥', direction: 'backward', focused: false, revision: 0 })
  expect(result.matchBottom).toBeGreaterThan(50)
  expect(result.matchBottom).toBeLessThanOrEqual(261)
  expect(Math.abs(result.restored - 115)).toBeLessThan(27)
})

test('outline IDs distinguish equal headings, reveal folded children and expire on deletion', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 440 })
  const host = await open(page, '# **春天**\n\n' + '正文\n\n'.repeat(25) + '## 春天\n\n尾段')
  const headings = await host.evaluate(h => h.command('outline')?.items as { id: string }[])
  expect(headings).toMatchObject([{ level: 1, text: '春天' }, { level: 2, text: '春天' }])
  expect(headings[0].id).not.toEqual(headings[1].id)
  await page.locator('h1 .mu-fold-toggle').click()
  await expect(page.locator('h2')).toBeHidden()
  const last = headings[1].id
  expect(await host.evaluate((h, id) => h.command('jump', { id }), last)).toMatchObject({ type: 'result' })
  await expect(page.locator('h2')).toBeInViewport()
  const stale = await host.evaluate((h, id) => {
    h.command('mode', { mode: 'source' })
    h.command('selectAll')
    h.command('insertText', { text: '新稿' })
    h.command('mode', { mode: 'edit' })
    return h.command('jump', { id })
  }, last)
  expect(stale).toMatchObject({ code: 'HEADING_NOT_FOUND' })
})
