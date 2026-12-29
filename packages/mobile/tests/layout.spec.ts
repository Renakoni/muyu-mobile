import { expect } from '@playwright/test'
import { open, test } from './host'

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
