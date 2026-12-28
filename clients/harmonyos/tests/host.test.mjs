import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const require = createRequire(new URL('../../../packages/mobile/package.json', import.meta.url))
const { chromium, expect } = require('@playwright/test')
const ts = require('typescript')
const main = new URL('../entry/src/main/', import.meta.url)
const raw = new URL('resources/rawfile/', main)

// Run the platform-independent parts of the ArkTS client without a device.
async function load(name) {
  const source = readFileSync(new URL('ets/' + name + '.ets', main), 'utf8')
  const js = ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext })
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
}

const { EditorSession } = await load('EditorSession')
const { BOOTSTRAP, CONNECT, ENTRY, OfflinePage, ORIGIN } = await load('OfflinePage')
const offline = new OfflinePage(readFileSync(new URL('editor/manifest.json', raw), 'utf8'))
const sample = readFileSync(new URL('roundtrip.md', raw), 'utf8')

test('only a manifest asset can load, and only index.html can be the main frame', () => {
  assert.equal(offline.resolve(ENTRY, 'GET', true).mime, 'text/html')
  assert.equal(offline.resolve(ENTRY, 'POST', true), undefined)
  assert.equal(offline.resolve(ENTRY, 'GET', false), undefined)
  for (const url of [ENTRY + '?demo', ENTRY + '#x', ORIGIN + '.test/index.html', 'file:///index.html',
    ORIGIN + '/assets/../index.html', ORIGIN + '/assets/%2e%2e/index.html', ORIGIN + '/roundtrip.md']) {
    assert.equal(offline.resolve(url, 'GET', true), undefined)
    assert.equal(offline.resolve(url, 'GET', false), undefined)
  }
})

test('an incompatible page never receives document content', () => {
  const host = new EditorSession('仅宿主可见')
  const sent = []
  const events = []
  host.start(raw => sent.push(raw), event => events.push(event))
  host.receive(JSON.stringify({ type: 'ready', protocol: 2, instanceId: 'other', commands: [] }))
  assert.deepEqual(sent, [])
  assert.deepEqual(events, ['failed'])
  assert.equal(host.active, false)
  host.dispose()
})

test('a stale, composing or failed reply cannot replace the copy or trigger a close', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const sent = []
  const events = []
  const host = new EditorSession('原稿')
  host.start(raw => sent.push(JSON.parse(raw)), event => events.push(event))
  const receive = fields => host.receive(JSON.stringify({ protocol: 1, instanceId: 'current', ...fields }))
  const result = fields => receive({ type: 'result', requestId: sent.at(-1).requestId, ...fields })
  receive({ type: 'ready', commands: ['undo'] })
  result()
  assert.equal(host.canRequest('focus'), false)
  host.snapshot('reopen')
  receive({ type: 'changed', revision: 2, pendingComposition: true })
  result({ revision: 2, markdown: '组词前的副本', pendingComposition: false })
  assert.equal(host.markdown, '原稿')
  assert.equal(host.composing, true)
  receive({ type: 'changed', revision: 3, pendingComposition: false })
  host.snapshot('reopen')
  result({ revision: 2, markdown: '过期副本', pendingComposition: false })
  host.snapshot('preview')
  result({ revision: 3, pendingComposition: false })
  host.snapshot('reopen')
  const oldId = sent.at(-1).requestId
  t.mock.timers.tick(5001)
  assert.ok(host.problem)
  host.snapshot('preview')
  result({ instanceId: 'expired', markdown: '其他实例', revision: 5, pendingComposition: false })
  result({ requestId: oldId, markdown: '超时回复', revision: 5, pendingComposition: false })
  assert.equal(host.markdown, '原稿')
  assert.deepEqual(events, [])
  assert.ok(!sent.some(request => request.type === 'close'))
  result({ markdown: '', revision: 4, pendingComposition: false })
  assert.equal(host.markdown, '')
  assert.deepEqual(events, ['preview'])
  host.snapshot('reopen')
  host.dispose()
  result({ markdown: '销毁后的回复', revision: 5, pendingComposition: false })
  t.mock.timers.tick(15000)
  assert.equal(host.markdown, '')
  assert.equal(sent.at(-1).type, 'snapshot')
  assert.deepEqual(events, ['preview'])
})

test('continuous editing and a slow command must not starve automatic copies', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const host = new EditorSession('初稿')
  const sent = []
  host.start(raw => sent.push(JSON.parse(raw)), assert.fail)
  const receive = fields => host.receive(JSON.stringify({ protocol: 1, instanceId: 'a', ...fields }))
  receive({ type: 'ready', commands: ['focus'] })
  receive({ type: 'result', requestId: 1 })
  for (let revision = 1; revision <= 5; revision++) {
    receive({ type: 'changed', revision, pendingComposition: false })
    t.mock.timers.tick(100)
  }
  assert.equal(sent.at(-1).type, 'snapshot')
  receive({ type: 'result', requestId: 2, revision: 5, pendingComposition: false, markdown: '第一份' })
  host.command('focus')
  receive({ type: 'changed', revision: 6, pendingComposition: false })
  t.mock.timers.tick(500)
  receive({ type: 'result', requestId: 3 })
  t.mock.timers.tick(500)
  assert.equal(sent.at(-1).type, 'snapshot')
  assert.equal(sent.at(-1).requestId, 4)
  host.dispose()
})

function startClosing() {
  const host = new EditorSession('旧文')
  const events = []
  let request
  host.start(raw => { request = JSON.parse(raw) }, event => events.push(event))
  const receive = fields => host.receive(JSON.stringify({
    protocol: 1, instanceId: 'a', type: 'result', requestId: request?.requestId, ...fields
  }))
  receive({ type: 'ready', commands: [] })
  receive()
  host.snapshot('reopen')
  receive({ revision: 1, pendingComposition: false, markdown: '新文' })
  assert.equal(request.type, 'close')
  assert.equal(request.revision, 1)
  return { host, events, receive }
}

test('a refused close preserves editing and only an acknowledged close permits remount', () => {
  const { host, events, receive } = startClosing()
  receive({ type: 'error', code: 'STALE_REVISION' })
  assert.ok(host.canRequest())
  assert.deepEqual(events, [])
  host.snapshot('reopen')
  receive({ revision: 2, pendingComposition: false, markdown: '最新' })
  receive()
  assert.deepEqual(events, ['closed'])
  assert.equal(host.markdown, '最新')
  host.dispose()
})

test('a lost close reply falls back to the confirmed copy and cannot remount late', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { host, events, receive } = startClosing()
  t.mock.timers.tick(5001)
  receive()
  assert.deepEqual(events, ['failed'])
  assert.equal(host.markdown, '新文')
  host.dispose()
})

test('actual bundle and transferred MessagePort preserve committed Chinese edits across reload', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 790 }, hasTouch: true, isMobile: true, offline: true })
  assert.equal(await page.evaluate(BOOTSTRAP), false)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => {
    const request = route.request()
    const asset = offline.resolve(request.url(), request.method(), request.isNavigationRequest())
    if (!asset) return route.abort()
    return route.fulfill({ path: fileURLToPath(new URL(asset.path, raw)), contentType: asset.mime })
  })
  let session
  const events = []
  await page.exposeFunction('toHost', message => session.receive(message))
  async function open(markdown) {
    session = new EditorSession(markdown)
    session.start(message => page.evaluate(raw => window.port.postMessage(raw), message), event => events.push(event))
    await page.goto(ENTRY)
    assert.equal(await page.evaluate(BOOTSTRAP), true)
    await page.evaluate(({ connect, origin }) => {
      const { port1, port2 } = new MessageChannel()
      window.port = port1
      port1.onmessage = event => window.toHost(event.data)
      window.postMessage(connect, origin, [port2])
    }, { connect: CONNECT, origin: ORIGIN })
    await expect.poll(() => session.canRequest()).toBe(true)
  }
  t.after(() => session?.dispose())
  await open(sample)
  await expect(page.getByRole('textbox')).toContainText('雨后散步')
  session.command('focus')
  await expect.poll(() => session.canRequest()).toBe(true)
  await page.keyboard.press('Control+Home')
  await page.keyboard.press('Control+Shift+ArrowDown')
  await page.keyboard.press('Control+Shift+ArrowDown')
  const selection = () => page.evaluate(() => getSelection().toString())
  const selected = await selection()
  assert.match(selected, /雨后散步[\s\S]*沿着河岸/)
  await page.setViewportSize({ width: 390, height: 420 })
  assert.equal(await selection(), selected)
  const input = await page.context().newCDPSession(page)
  await input.send('Input.imeSetComposition', { text: 'hao', selectionStart: 3, selectionEnd: 3 })
  await expect.poll(() => session.composing).toBe(true)
  session.snapshot('reopen')
  session.command('undo')
  assert.equal(session.markdown, sample)
  assert.deepEqual(events, [])
  await input.send('Input.insertText', { text: '好' })
  await expect.poll(() => session.markdown).toContain('好')
  const edited = session.markdown
  assert.doesNotMatch(edited, /雨后散步|沿着河岸|hao/)
  assert.match(edited, /随身清单/)
  session.command('undo')
  await expect.poll(() => session.markdown).toBe(sample)
  assert.equal(await selection(), selected)
  session.command('redo')
  await expect.poll(() => session.markdown).toBe(edited)

  session.snapshot('preview')
  await expect.poll(() => events).toEqual(['preview'])
  session.snapshot('reopen')
  await expect.poll(() => events).toEqual(['preview', 'closed'])
  session.dispose()
  await open(session.markdown)
  await expect(page.getByRole('textbox')).toContainText('好')
  session.snapshot('preview')
  await expect.poll(() => events).toEqual(['preview', 'closed', 'preview'])
  assert.equal(session.markdown, edited)
  assert.deepEqual(errors, [])
})
