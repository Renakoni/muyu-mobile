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

test('a large list and table leave the leading paragraph editable without exposing partial containers', async ({ page }) => {
  await page.goto(origin + '/index.html')
  const host = await connect(page)
  const row = '| 春 '.repeat(32) + '|\n'
  const table = row + '| --- '.repeat(32) + '|\n' + row.repeat(32)
  const list = '- [最后链接](https://example.test/tail)\n' + '- 初夏\n'.repeat(999)
  const result = await host.evaluate(async (h, { table, list }) => {
    const original = '开头\n\n' + list + '\n' + table + '\n## 尾声\n'
    h.request('open', { markdown: original })
    const loading = !!document.querySelector('[aria-busy=true]')
    const rows = document.querySelectorAll('li, tr').length
    h.command('insertText', { text: '新' })
    const changed = h.request('snapshot')?.markdown
    const jump = (h.command('outline')!.items as { id: string }[])[0].id
    h.command('undo')
    const restored = h.request('snapshot')?.markdown
    h.command('mode', { mode: 'read' })
    const search = await h.commandAsync('search', { query: '初夏' })
    h.command('search', { query: '' })
    return { loading, rows, original, changed, restored, search, target: h.command('jump', { id: jump })?.type }
  }, { table, list })
  expect(result.loading).toBe(true)
  expect(result.rows).toBe(0)
  expect(result.changed).toBe('新' + result.original.replaceAll('| 春 ', '| 春  '))
  expect(result.restored).toBe(result.original)
  expect(result.search).toMatchObject({ count: 999 })
  expect(result.target).toBe('result')
  await expect(page.locator('li')).toHaveCount(1000)
  await expect(page.locator('tr')).toHaveCount(33)
  await expect(page.getByRole('link', { name: '最后链接' })).toHaveCount(1)
  await expect(page.locator('.mu-editor [contenteditable=true]')).toHaveCount(0)
  await expect(page.locator('h2')).toBeInViewport()
})

test('closing and reopening during a pending list search works before the first paint', async ({ page }) => {
  await page.addInitScript(() => { window.requestAnimationFrame = () => 0 })
  await page.goto(origin + '/index.html')
  const first = await connect(page)
  const original = '起点\n\n' + '- [ ] 早上好\n'.repeat(1200) + '\n## 终点\n\n结尾🌱\n'
  const closed = await first.evaluate((h, markdown) => {
    h.request('open', { markdown })
    const pending = h.command('search', { query: '早上好' })
    h.command('insertText', { text: '新' })
    const saved = h.request('snapshot')!
    const reply = h.request('close', { revision: saved.revision })
    return { pending, saved, reply, count: h.messages.length }
  }, original)
  expect(closed.pending).toBeUndefined()
  expect(closed.saved).toMatchObject({ markdown: '新' + original, pendingComposition: false })
  expect(closed.reply?.type).toBe('result')

  const next = await connect(page)
  const result = await next.evaluate(async (h, markdown) => {
    h.request('open', { markdown })
    const stale = h.commandAsync('search', { query: '早上好' })
    const tail = h.commandAsync('search', { query: '结尾🌱' })
    return { stale: await stale, tail: await tail, snapshot: h.request('snapshot') }
  }, closed.saved.markdown)
  expect(result.stale.code).toBe('STALE_SEARCH')
  expect(result.tail).toMatchObject({ count: 1 })
  expect(result.snapshot).toMatchObject({ markdown: closed.saved.markdown, revision: 0 })
  expect(await first.evaluate(h => h.messages.length)).toBe(closed.count)
  await expect(page.locator('li')).toHaveCount(1200)
  await expect(page.locator('.mu-highlight')).toBeInViewport()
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

test('native Select All during loading copies the tail and can undo a full cut', async ({ page }) => {
  for (const mode of ['edit', 'read']) {
    await page.goto(origin + '/index.html')
    const host = await connect(page)
    const result = await host.evaluate((h, { markdown, mode }) => {
      h.request('open', { markdown })
      h.command('focus')
      h.command('mode', { mode })
      const editor = document.querySelector('.mu-editor')!
      const word = editor.querySelector('p .mu-plain-text')!.firstChild!
      const copy = (type: string) => {
        const clipboardData = new DataTransfer()
        editor.dispatchEvent(new ClipboardEvent(type, { clipboardData, bubbles: true, cancelable: true }))
        return clipboardData.getData('text/plain')
      }
      word.dispatchEvent(new Event('selectstart', { bubbles: true, cancelable: true }))
      getSelection()!.setBaseAndExtent(word, 0, word, 2)
      const first = copy('copy')
      const loading = !editor.querySelector('h2')
      document.execCommand('selectAll')
      const all = copy(mode === 'edit' ? 'cut' : 'copy')
      const after = h.request('snapshot')?.markdown
      if (mode === 'edit') h.command('undo')
      return { first, loading, all, after, restored: h.request('snapshot')?.markdown }
    }, { markdown, mode })
    expect(result.first).toBe('开头')
    expect(result.loading).toBe(true)
    expect(result.all).toBe(markdown)
    expect(result.after).toBe(mode === 'edit' ? '\n' : markdown)
    expect(result.restored).toBe(markdown)
  }
})

for (const mode of ['edit', 'read']) {
  test(`keyboard Select All works before focus in ${mode} mode and leaves other inputs alone`, async ({ page }) => {
    await page.goto(origin + '/index.html')
    const host = await connect(page)
    await page.clock.install()
    await page.clock.pauseAt(new Date(Date.now() + 60_000))
    await host.evaluate((h, { markdown, mode }) => {
      h.request('open', { markdown })
      h.command('mode', { mode })
      const input = document.body.appendChild(document.createElement('input'))
      input.value = '搜索'
      input.focus()
    }, { markdown, mode })
    await page.keyboard.press('Control+a')
    const field = page.locator('body > input')
    expect(await field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, 2])
    expect(await page.locator('h2').count()).toBe(0)
    await field.evaluate(el => {
      el.remove()
      getSelection()!.removeAllRanges()
    })
    await page.keyboard.press('Control+a')
    expect(await page.evaluate(() => getSelection()!.toString())).toContain('最后一行')
    const text = await page.evaluate(() => {
      const clipboardData = new DataTransfer()
      document.dispatchEvent(new ClipboardEvent('copy', { clipboardData, cancelable: true }))
      return clipboardData.getData('text/plain')
    })
    expect(text).toBe(markdown)
  })
}

test('source edits and history keep the first paragraph editable while the tail is loading', async ({ page }) => {
  await page.goto(origin + '/index.html')
  const host = await connect(page)
  const result = await host.evaluate(async (h, markdown) => {
    h.request('open', { markdown })
    h.command('focus')
    h.command('mode', { mode: 'source' })
    h.command('insertText', { text: '新' })
    const sample = () => ({ markdown: h.request('snapshot')?.markdown, tail: !!document.querySelector('h2') })
    h.command('mode', { mode: 'edit' })
    const edit = sample()
    h.command('undo')
    const undo = sample()
    h.command('redo')
    const redo = sample()
    h.command('insertText', { text: '春' })
    const snapshot = h.request('snapshot')
    const match = await h.commandAsync('search', { query: '最后一行' })
    return { steps: [edit, undo, redo], snapshot, match }
  }, markdown)
  expect(result.steps).toEqual([
    { markdown: '新' + markdown, tail: false },
    { markdown, tail: false },
    { markdown: '新' + markdown, tail: false },
  ])
  expect(result.snapshot).toMatchObject({ markdown: '新春' + markdown, revision: 4 })
  expect(result.match).toMatchObject({ count: 1 })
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
