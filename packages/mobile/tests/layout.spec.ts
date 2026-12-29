import { expect } from '@playwright/test'
import { connect, open, test } from './host'

test('host locale controls the accessible labels of editing, folding and reading across mounts', async ({ page }) => {
  const markdown = '# 早春\n\n~~~text\n江边\n~~~\n'
  const host = await open(page, markdown, { locale: 'zh-Hans-CN' })
  await expect(page.getByRole('textbox', { name: '文档' })).toHaveCount(1)
  const fold = page.getByRole('button', { name: '折叠此部分' })
  await expect(fold).toHaveAttribute('aria-expanded', 'true')
  await fold.press('Enter')
  await expect(page.getByRole('button', { name: '展开此部分' })).toHaveAttribute('aria-expanded', 'false')
  await host.evaluate(h => h.command('mode', { mode: 'read' }))
  await expect(page.getByRole('document', { name: '只读文档' })).toHaveCount(1)
  await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('早春')
  await host.evaluate(h => h.request('close', { revision: h.request('snapshot')!.revision }))
  const next = await connect(page)
  expect(await next.evaluate(h => h.request('open', { markdown: '', locale: '../zh' }))).toMatchObject({ code: 'INVALID_ARGUMENT' })
  await next.evaluate((h, markdown) => h.request('open', { markdown, locale: 'zh-HK' }), markdown)
  await expect(page.getByRole('textbox', { name: '文件' })).toHaveCount(1)
  await expect(page.getByRole('button', { name: '摺疊此區段' })).toHaveCount(1)
  await expect(page.locator('.mu-code-copy')).toHaveAccessibleName('複製內容')
  expect(await next.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown, revision: 0 })
})

test('changing language keeps the folded section, pending input, selection and undo stack', async ({ page }) => {
  const markdown = '河岸\n\n# 早春\n\n薄雾\n'
  const host = await open(page, markdown, { locale: 'en' })
  await host.evaluate(h => {
    h.command('focus')
    h.command('insertText', { text: '新' })
  })
  await page.getByRole('button', { name: 'Fold this section', exact: true }).click()
  const input = await page.locator('p .mu-content').first().elementHandle()
  await input!.dispatchEvent('compositionstart')
  const draft = await host.evaluate(h => {
    h.command('style', { locale: 'zh-CN' })
    return h.request('snapshot')
  })
  expect(draft).toMatchObject({ markdown: '新' + markdown, pendingComposition: true })
  await expect(page.getByRole('button', { name: '展开此部分' })).toHaveAttribute('aria-expanded', 'false')
  expect(await input!.evaluate(node => node.isConnected)).toBe(true)
  await input!.dispatchEvent('compositionend')
  const state = await host.evaluate(h => {
    const token = h.command('state')?.selectionToken
    h.command('style', { locale: 'de-AT' })
    return { token, next: h.command('state') }
  })
  expect(state.next).toMatchObject({ selectionToken: state.token, canUndo: true, revision: draft!.revision })
  await expect(page.getByRole('textbox', { name: 'Dokument' })).toHaveCount(1)
  await host.evaluate(h => h.command('undo'))
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown })
})

test('large Chinese headings, code and wide tables fit a narrow themed page', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  const markdown = '# 雨后的**春天**，沿着河岸一直走到石桥旁边。\n\n正文［全角］！\n\n'
    + '| 时间 | 地点 | 天气 | 风向 | 图片 |\n|---|---|---|---|---|\n| 09:30 | 湖边 | 多云 | 南风 | 1 |\n\n'
    + '```js\nconst veryLongName = "abcdefghijklmnopqrstuvwxyz"\n```'
  const host = await open(page, markdown)
  const result = await host.evaluate(h => h.command('style', {
    dark: true, fontSize: 32, lineHeight: 1.8, background: '#171819', foreground: '#edf0f5', accent: '#80cfff',
  }))
  expect(result).toMatchObject({ type: 'result' })
  await page.evaluate(() => document.fonts.ready)
  const sizes = await page.evaluate(() => {
    const heading = document.querySelector('h1')!
    const body = document.querySelector('p')!
    const table = document.querySelector('.mu-table')!
    const fold = heading.querySelector('.mu-fold-toggle')!.getBoundingClientRect()
    const title = heading.querySelector('.mu-content')!.getBoundingClientRect()
    return {
      headingFont: parseFloat(getComputedStyle(heading).fontSize),
      headingLine: parseFloat(getComputedStyle(heading).lineHeight),
      headingWrapped: title.height > 150,
      textClear: title.bottom <= body.getBoundingClientRect().top && title.right <= fold.left + 1,
      foldAccessible: fold.width >= 44 && fold.right <= innerWidth,
      font: getComputedStyle(body).fontSize,
      ink: getComputedStyle(body).color,
      line: parseFloat(getComputedStyle(body).lineHeight),
      overflow: document.documentElement.scrollWidth - innerWidth,
      tableScrolls: table.scrollWidth > table.clientWidth && getComputedStyle(table).overflowX === 'auto',
    }
  })
  expect(sizes).toMatchObject({
    headingWrapped: true, textClear: true, foldAccessible: true, font: '32px',
    ink: 'rgb(237, 240, 245)', overflow: 0, tableScrolls: true,
  })
  expect(sizes.line).toBeCloseTo(57.6, 1)
  expect(sizes.headingFont).toBeGreaterThan(32)
  expect(sizes.headingLine).toBeGreaterThanOrEqual(sizes.headingFont * 1.35)
  await expect(page.locator('.mu-code-block')).toHaveCSS('color', sizes.ink)
  expect(await host.evaluate(h => h.command('style', { foreground: 'url(https://outside.test)', fontSize: 10 })))
    .toMatchObject({ code: 'INVALID_ARGUMENT' })
  await expect(page.locator('p').first()).toHaveCSS('font-size', '32px')
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ revision: 0, markdown })
})
