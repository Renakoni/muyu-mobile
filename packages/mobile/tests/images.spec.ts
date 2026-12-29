import { expect } from '@playwright/test'
import { connect, open, origin, test } from './host'

const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
const imageBase = '/muyu-images/doc_A-1/'

test('a pending list retains the first image through a permission refresh before the first frame', async ({ page }) => {
  const image = '![春](data:image/png;base64,' + pixel.toString('base64') + ')'
  const markdown = '开头\n\n- ' + image + '\n' + '- 初夏\n'.repeat(1400)
  // A newly opened WebView can process requests before it delivers any animation frames.
  await page.addInitScript(() => { window.requestAnimationFrame = () => 0 })
  await page.goto(origin + '/index.html')
  const host = await connect(page)
  const state = await host.evaluate((h, markdown) => {
    h.request('open', { markdown })
    h.command('reloadImages')
    return h.request('snapshot')
  }, markdown)
  expect(state).toMatchObject({ markdown, revision: 0 })
  await expect(page.locator('li').first().locator('img')).toHaveJSProperty('naturalWidth', 1)
})

test('only scoped image requests leave the editor and permission changes retry the same references', async ({ page }) => {
  const file = 'marktext-image://local/春%20(2).png'
  const linked = 'marktext-image://android/content%3A%2F%2Ffiles%2F1'
  const relative = '图/溪水 (2).png'
  const original = '![春](' + file + ')\n\n![夏][ref]\n\n[ref]: ' + linked + '\n\n<img src="' + relative + '">'
  const urls: string[] = []
  let permitted = false
  await page.route(origin + imageBase + '**', async route => {
    const url = route.request().url()
    urls.push(url)
    if (!permitted && url.endsWith(encodeURIComponent(relative))) return route.fulfill({ status: 404 })
    return route.fulfill({ contentType: 'image/png', body: pixel })
  })
  const host = await open(page, original, { imageBase })
  const images = page.locator('.mu-container img')
  await expect(images).toHaveCount(2)
  const paths = [file, linked, relative].map(src => origin + imageBase + encodeURIComponent(src))
  await expect.poll(() => new Set(urls)).toEqual(new Set(paths))
  permitted = true
  expect(await host.evaluate(h => h.command('reloadImages'))).toMatchObject({ type: 'result' })
  await expect(images).toHaveCount(3)
  await host.evaluate(h => h.command('mode', { mode: 'read' }))
  await images.first().click()
  await expect.poll(() => host.evaluate(h => h.messages.filter(m => m.type === 'image'))).toMatchObject([{ src: file }])
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ revision: 0, markdown: original })
  expect(new Set(urls)).toEqual(new Set(paths))
})

test('host inserts retain encoded references and reject stale selections and unsafe paths', async ({ page }) => {
  const host = await open(page, '正文\n')
  const src = 'marktext-image://android/content%3A%2F%2Ffiles%2F10%2520a'
  const result = await host.evaluate((h, src) => {
    h.command('focus')
    const selectionToken = h.command('state')!.selectionToken
    const image = h.command('image', { src, selectionToken, alt: '图[一]' })
    const late = h.command('image', { src, selectionToken })
    const paths = ['../a', '%2e%2e/a', '/dir/a', 'https://example.org', 'file:///notes/a', 'content://files/3']
    const rejected = paths.map(src => h.command('image', { src })?.code)
    return { image, late, rejected, sample: h.request('snapshot') }
  }, src)
  expect(result.image).toMatchObject({ type: 'result' })
  expect(result.late).toMatchObject({ code: 'STALE_SELECTION' })
  expect(result.rejected).toEqual(Array(6).fill('INVALID_ARGUMENT'))
  expect(result.sample).toMatchObject({ markdown: '![图\\[一\\]](' + src + ')正文\n' })
  const fields = await host.evaluate((h, revision) => h.export(revision), Number(result.sample!.revision))
  expect(fields.images).toMatchObject([{ src }])
  await host.evaluate(h => h.command('undo'))
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown: '正文\n' })
})

test('offline PlantUML is searchable source and local diagrams still render', async ({ page }) => {
  const code = '@startuml\n小满 -> 芒种: 插秧\n@enduml'
  const markdown = '开头\n\n~~~~plantuml 田间\n' + code + '\n~~~~\n\n~~~mermaid\ngraph LR\nA --> B\n~~~\n'
  await page.goto(origin + '/index.html')
  const host = await connect(page)
  // CSP can stop an image before it reaches the host's resource loader.
  const blocked = await page.evaluateHandle(() => {
    const blocked: string[] = []
    document.addEventListener('securitypolicyviolation', event => blocked.push(event.violatedDirective))
    return blocked
  })
  await host.evaluate((h, markdown) => {
    h.request('open', { markdown })
    h.command('mode', { mode: 'read' })
  }, markdown)
  await expect(page.locator('.mu-diagram-preview svg')).toBeVisible()
  expect(await host.evaluate(h => h.command('search', { query: '小满' }))).toMatchObject({ count: 1 })
  await expect(page.locator('.mu-code-block code')).toHaveText(code)
  expect(await blocked.jsonValue()).toEqual([])
  expect(await host.evaluate(h => h.request('snapshot'))).toMatchObject({ markdown, revision: 0 })
})

test('editing an unrelated paragraph preserves the original code and diagram fences', async ({ page }) => {
  const markdown = '开头\n\n~~~~plantuml 田间\n@startuml\n小满 -> 芒种: 插秧\n@enduml\n~~~~\n\n~~~~mermaid 岸边\ngraph LR\nA --> B\n~~~~\n'
  const host = await open(page, markdown)
  const saved = await host.evaluate(h => {
    h.command('focus')
    h.command('insertText', { text: 'Week' })
    return h.request('snapshot')
  })
  expect(saved).toMatchObject({ markdown: 'Week' + markdown })
})

test('invalid image bases fail closed and remote or private URLs never start loads', async ({ page }) => {
  await page.goto(origin + '/index.html')
  const host = await connect(page)
  const attempts = await host.evaluate(h => ['https://example.org/', '//example.org/', '/muyu-images/../', '/assets/']
    .map(imageBase => h.request('open', { markdown: '', imageBase })?.code))
  expect(attempts).toEqual(Array(4).fill('INVALID_ARGUMENT'))
  const requested: string[] = []
  page.on('request', request => { if (request.resourceType() === 'image') requested.push(request.url()) })
  const markdown = ['https://example.org/a.jpg', 'file:///secret.jpg', 'content://other/3', '../x.jpg']
    .map(url => '![图](' + url + ')').join('\n\n')
  await host.evaluate((h, fields) => h.request('open', fields), { markdown, imageBase })
  await host.evaluate(h => h.command('mode', { mode: 'read' }))
  await expect(page.locator('.mu-image-fail')).toHaveCount(4)
  expect(requested).toEqual([])
})
