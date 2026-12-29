import { expect } from '@playwright/test'
import { open, test } from './host'

test('link targets honor Markdown boundaries and keep existing escapes in the toolbar and reader', async ({ page }) => {
  const href = 'https://a.test?q=a%20b&next=%2Fnotes#top'
  const original = href + '\n\n资料：（https://a.test/指南），https://b.test。\n\n' +
    '(https://c.test/wiki/A_(B))(https://d.test/y)\n\n' +
    '[说明][ref]\n\n[ref]: https://a.test/r\n\n' +
    '<https://a.test/a%20b> www.b.test/page\n\n' +
    '`https://example.test`' +
    '\n\n~~~\nhttps://inside.test\n~~~\n\nuser@chat prefixedhttps://a.test'
  const host = await open(page, original)
  await host.evaluate(h => h.command('focus'))
  await page.keyboard.press('ArrowRight')
  expect(await host.evaluate(h => h.command('state'))).toMatchObject({ href })
  await page.locator('.mu-reference-link').click()
  expect(await host.evaluate(h => h.command('state'))).toMatchObject({ href: 'https://a.test/r' })
  expect(await host.evaluate(h => h.messages.filter(m => m.type === 'link'))).toEqual([])
  await host.evaluate(h => h.command('mode', { mode: 'read' }))
  const links = page.getByRole('link')
  expect(await links.evaluateAll(nodes => nodes.map(node => node.getAttribute('href')))).toEqual([
    href, 'https://a.test/指南', 'https://b.test', 'https://c.test/wiki/A_(B)', 'https://d.test/y',
    'https://a.test/r', 'https://a.test/a%20b', 'http://www.b.test/page',
  ])
  await links.first().tap()
  await expect.poll(() => host.evaluate(h => h.messages.filter(m => m.type === 'link'))).toMatchObject([{ href }])
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ revision: 0, markdown: original })
})

test('scroll, drag, double tap, stale targets and repeat Enter cannot cause extra launches', async ({ page }) => {
  const host = await open(page, '[跳转](https://a.test)\n\n[本页](#here)\n\n[本地](notes.md)')
  await host.evaluate(h => h.command('mode', { mode: 'read' }))
  const link = page.locator('.mu-link').first()
  await link.click()
  await page.evaluate(() => document.dispatchEvent(new Event('scroll')))
  await page.waitForTimeout(350)
  await link.dblclick()
  await page.evaluate(() => document.getSelection()?.removeAllRanges())
  await link.evaluate(node => {
    node.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary: true }))
    node.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, isPrimary: true, clientX: 50 }))
    node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
  })
  await page.waitForTimeout(350)
  await link.click()
  await host.evaluate(h => {
    h.command('mode', { mode: 'edit' })
    h.command('mode', { mode: 'read' })
  })
  await page.waitForTimeout(350)
  await page.locator('.mu-link').nth(1).press('Enter')
  await page.locator('.mu-link').nth(2).press('Enter')
  expect(await host.evaluate(h => h.messages.filter(m => m.type === 'link'))).toEqual([])
  await link.press('Enter')
  await link.dispatchEvent('keydown', { key: 'Enter', repeat: true })
  expect(await host.evaluate(h => h.messages.filter(m => m.type === 'link'))).toMatchObject([{ href: 'https://a.test' }])
})

test('link insertion keeps the selected label and rejects private and malformed URLs', async ({ page }) => {
  const host = await open(page, '说明\n')
  const href = 'https://a.test/x%2Fy'
  const result = await host.evaluate((h, href) => {
    h.command('focus')
    h.command('selectAll')
    const selectionToken = h.command('state')!.selectionToken
    const failures = ['javascript:bad()', './doc', '#id', 'https:notes.md', 'tel:%0a9']
      .map(href => h.command('link', { href })?.code)
    const reply = h.command('link', { href, selectionToken })
    return { failures, reply, copy: h.request('snapshot') }
  }, href)
  expect(result.failures).toEqual(Array(5).fill('INVALID_ARGUMENT'))
  expect(result.reply).toMatchObject({ type: 'result' })
  expect(result.copy).toMatchObject({ markdown: '[说明](' + href + ')\n' })
})
