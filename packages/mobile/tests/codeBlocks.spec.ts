import { expect } from '@playwright/test'
import { connect, open, origin, test } from './host'

test('the first code language can be edited beside the copy button at large type', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 540 })
  const info = 'js title="江边有座小小的石桥"'
  const markdown = '~~~~' + info + '\nconsole.log(1)\n~~~~\n'
  const host = await open(page, markdown)
  await host.evaluate(h => h.command('style', { fontSize: 28, dark: true }))
  await page.locator('.mu-codeblock-content').tap()
  const language = page.locator('.mu-language-input')
  await expect(language).toBeInViewport({ ratio: 0.99 })
  const field = (await language.boundingBox())!
  const copy = (await page.locator('.mu-code-copy').boundingBox())!
  expect(field.x + field.width).toBeLessThanOrEqual(copy.x)
  expect(copy.width).toBeGreaterThanOrEqual(44)
  expect(copy.height).toBeGreaterThanOrEqual(44)
  await language.tap()
  await page.keyboard.press('End')
  await page.keyboard.insertText(' 春')
  await page.keyboard.press('Enter')
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown: markdown.replace(info, info + ' 春') })
})

test('a read-only code button copies only its block without a selection and reports refused writes', async ({ page }) => {
  await page.goto(origin + '/index.html')
  const writes = await page.evaluateHandle(() => {
    const writes: string[] = []
    document.execCommand = command => {
      if (command === 'copy') writes.push('unexpected fallback')
      return false
    }
    Object.defineProperty(navigator, 'clipboard', { value: {
      async writeText(text: string) {
        if (writes.length) throw new Error('Permission denied')
        writes.push(text)
      },
    } })
    return writes
  })
  const host = await connect(page)
  const code = 'let π = 3.14\nconsole.log(π)'
  const markdown = '前文\n\n~~~ts\n' + code + '\n~~~\n'
  await host.evaluate((h, markdown) => {
    h.request('open', { markdown, locale: 'zh-CN' })
    h.command('mode', { mode: 'read' })
    getSelection()?.removeAllRanges()
  }, markdown)
  const copy = page.locator('.mu-code-copy')
  await copy.tap()
  await expect(copy).toHaveAccessibleName('已复制')
  expect(await writes.jsonValue()).toEqual([code])
  await copy.tap()
  await expect(copy).toHaveAccessibleName('复制失败，请重试。')
  expect(await writes.jsonValue()).toEqual([code])
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown, revision: 0 })
})

test('without the Clipboard API only the button gesture can copy unselected code', async ({ page }) => {
  await page.goto(origin + '/index.html')
  const copies = await page.evaluateHandle(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
    const copies: string[] = []
    document.execCommand = command => {
      if (command !== 'copy') return false
      const clipboardData = new DataTransfer()
      const event = new ClipboardEvent('copy', { cancelable: true, clipboardData })
      document.dispatchEvent(event)
      copies.push(clipboardData.getData('text/plain'))
      return event.defaultPrevented
    }
    return copies
  })
  const host = await connect(page)
  await host.evaluate(h => {
    h.request('open', { markdown: '~~~text\n一行\n二行\n~~~\n' })
    h.command('mode', { mode: 'read' })
    getSelection()?.removeAllRanges()
  })
  await page.locator('.mu-code-copy').tap()
  expect(await copies.jsonValue()).toEqual(['一行\n二行'])
  expect(await page.evaluate(() => {
    getSelection()?.removeAllRanges()
    return document.execCommand('copy')
  })).toBe(false)
  expect(await copies.jsonValue()).toEqual(['一行\n二行', ''])
})
