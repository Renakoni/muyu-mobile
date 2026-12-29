import { expect } from '@playwright/test'
import { connect, open, test } from './host'

test('sharing returns UTF-16 offsets in the exact snapshot and rejects stale or composing exports', async ({ page }) => {
  const src = 'marktext-image://local/春天%20(2).png'
  const linked = 'marktext-image://android/content%3A%2F%2Fexample.org%2F1'
  const original = '🌱 ' + src + '\r\n\r\n' +
    '[图]: <' + linked + '>\r\n\r\n' +
    '![甲][图] ![乙][图] ![丙](' + src + ' "标题")\r\n\r\n' +
    '~~~md\r\n![例](' + linked + ')\r\n~~~\r\n\r\n' +
    '![相对](fig/1.png) ![远程](https://example.org/a.png)'
  const host = await open(page, original)
  const fields = await host.evaluate(h => h.export(0))
  expect(fields).toMatchObject({ markdown: original, revision: 0, pendingComposition: false })
  expect(fields).not.toHaveProperty('html')
  const ranges = fields.images as Array<{ src: string, start: number, end: number }>
  expect(ranges.map(i => i.src)).toEqual([linked, src, 'fig/1.png', 'https://example.org/a.png'])
  expect(ranges[0].start).toEqual(original.indexOf(linked))
  expect(ranges[1].start).toEqual(original.lastIndexOf(src))
  for (const { src, start, end } of ranges) expect(original.slice(start, end)).toBe(src)
  await page.locator('.mu-editor').dispatchEvent('compositionstart')
  expect(await host.evaluate(h => h.export(0))).toMatchObject({ code: 'COMPOSITION_PENDING' })
  await page.locator('.mu-editor').dispatchEvent('compositionend')
  await host.evaluate(h => h.command('insertText', { text: '新' }))
  expect(await host.evaluate(h => h.export(0))).toMatchObject({ code: 'STALE_REVISION' })
})

test('print output embeds equation fonts and restricts image URLs and document markup', async ({ page }) => {
  const src = 'marktext-image://local/图%20(1).png'
  const original = '# 甲\r\n\r\n' +
    '![图](<' + src + '>)\r\n\r\n$y=x^2$\r\n\r\n' +
    '<img src="图/a b.png" onerror="bad()" srcset="https://example.org/leak 2x">\r\n\r\n' +
    '<span style="background:url(https://example.org/leak)">乙</span>\r\n\r\n' +
    '[链接](javascript:bad())\r\n\r\n<script>bad()</script>'
  const host = await open(page, original)
  const printed = await host.evaluate(async h => {
    const blocked: string[] = []
    document.addEventListener('securitypolicyviolation', event => blocked.push(event.effectiveDirective))
    const result = await h.export(0, true)
    if (result.type !== 'result') throw new Error(String(result.code))
    const html = result.html as string
    const template = document.createElement('template')
    template.innerHTML = html
    const doc = template.content
    const css = doc.querySelector('style')?.textContent ?? ''
    return {
      heading: doc.querySelector('h1')?.textContent,
      blocked,
      math: doc.querySelector('.katex')?.getAttribute('aria-label'),
      fonts: Array.from(css.matchAll(/@font-face\s*\{[^}]+\}/g), m => m[0].includes('data:')),
      external: /url\(\s*['"]?(?!['"]?data:)(?:https?:|file:|\.{0,2}\/)/i.test(css),
      sources: [...doc.querySelectorAll('img')].map(i => i.getAttribute('src')),
      unsafe: !!doc.querySelector('script,iframe,link,[onerror],[srcset],[href^="javascript:"],[style*="url"]'),
      policy: doc.querySelector('meta[http-equiv]')?.getAttribute('content'),
    }
  })
  expect(printed.heading).toBe('甲')
  expect(printed.blocked).toEqual([])
  expect(printed.math).toBe('y=x^2')
  expect(printed.fonts.length).toBeGreaterThan(0)
  expect(printed.fonts.every(Boolean)).toBe(true)
  expect(printed.external).toBe(false)
  expect(printed.sources).toEqual([src, '图/a b.png'].map(value =>
    'https://print.marktext.invalid/image/' + encodeURIComponent(value)))
  expect(printed.unsafe).toBe(false)
  expect(printed.policy).toContain("default-src 'none'")
})

test('an edit or disposal during lazy export cannot deliver an obsolete copy', async ({ page }) => {
  const host = await open(page, '原始')
  const reply = await host.evaluate(h => {
    const pending = h.export(0, true)
    h.command('insertText', { text: '先改' })
    return pending
  })
  expect(reply).toMatchObject({ code: 'STALE_REVISION' })
  const count = await host.evaluate(h => {
    const sample = h.request('snapshot')!
    h.command('export', { revision: sample.revision, print: true })
    h.request('close', { revision: sample.revision })
    return h.messages.length
  })
  const next = await connect(page)
  await next.evaluate(h => h.request('open', { markdown: '后稿' }))
  expect(await next.evaluate(h => h.export(0))).toMatchObject({ markdown: '后稿' })
  expect(await host.evaluate(h => h.messages.length)).toBe(count)
})
