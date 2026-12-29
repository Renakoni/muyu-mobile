// Compare any two extracted production bundles with the same host, inputs and browser.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from '@playwright/test'

const directory = resolve(process.argv[2] ?? 'dist/editor')
const manifest = JSON.parse(readFileSync(resolve(directory, 'manifest.json'), 'utf8'))
const origin = 'https://editor.test'
const row = '| 单元格 '.repeat(100) + '|\n'
const sentence = '沿着**石桥**一直走到日落，沿途经过不少村庄，河边的芦苇有一片被风吹倒了。'

// Uncompressed RGB makes both the Markdown size and decoded area predictable.
function bitmap() {
  const buffer = Buffer.alloc(54 + 1024 * 512 * 3)
  buffer.write('BM')
  buffer.writeUInt32LE(buffer.length, 2)
  buffer.writeUInt32LE(54, 10)
  buffer.writeUInt32LE(40, 14)
  buffer.writeUInt32LE(1024, 18)
  buffer.writeUInt32LE(512, 22)
  buffer.writeUInt16LE(1, 26)
  buffer.writeUInt16LE(24, 28)
  return '![内嵌](data:image/bmp;base64,' + buffer.toString('base64') + ')'
}

const samples = {
  short: () => '春天的第一场雨。\n\n'.repeat(8),
  handoff: () => (sentence.repeat(5) + '\n\n').repeat(1200),
  paragraphs: () => '桃花落，闲池阁。**春来** 是日。\n\n'.repeat(10000),
  headings: () => '## 窗外下了一场雨\n\n'.repeat(10000),
  line: () => '春天的第一场雨。'.repeat(25000),
  list: () => '- 早上好\n'.repeat(10000),
  tasks: () => '- [ ] 早上好\n'.repeat(10000),
  taskStart: () => '- [ ] 开头\n' + '- [ ] 早上好\n'.repeat(9999),
  quotes: () => '> > > > 早上好\n>\n> 春天\n\n'.repeat(1000),
  table: () => row + '| ------ '.repeat(100) + '|\n' + row.repeat(50),
  math: () => '$a^2+b^2=c^2$ 和 $x=1$\n\n'.repeat(200),
  image: bitmap,
  mixed: () => ('## 沿途的村庄\n\n' + sentence + '\n\n~~~js\nlet x = 5\n~~~\n\n$x^2$\n\n').repeat(100) + bitmap(),
}
const names = process.argv.length > 3 ? process.argv.slice(3) : Object.keys(samples)
const drafts = Number(process.env.DRAFTS ?? 1)
const target = Number(process.env.TARGET_BYTES ?? 0)
assert(Number.isSafeInteger(drafts) && drafts > 0)
assert(Number.isSafeInteger(target) && target >= 0)

async function measure({ text, drafts, sample }) {
  const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  const pending = new Map()
  let receive
  let id = 0
  let ready
  const unmount = window.muyu.mount({
    send(raw) {
      const reply = JSON.parse(raw)
      if (reply.type === 'ready') ready = reply
      const resolve = pending.get(reply.requestId)
      if (resolve) {
        pending.delete(reply.requestId)
        resolve(reply)
      }
    },
    listen(cb) {
      receive = cb
      return () => { receive = undefined }
    },
  })
  const request = async (type, args = {}) => {
    const reply = await new Promise(resolve => {
      pending.set(++id, resolve)
      receive(JSON.stringify({ protocol: ready.protocol, instanceId: ready.instanceId, requestId: id, type, ...args }))
    })
    if (reply.type !== 'result') throw new Error(reply.code)
    return reply
  }
  const command = (command, args = {}) => request('command', { command, ...args })
  const report = {}
  const sampleHeap = () => {
    report.heap = Math.max(report.heap ?? 0, performance.memory.usedJSHeapSize)
  }
  const file = new File([text], 'sample.md')
  let previous = performance.now()
  const mark = name => {
    const time = performance.now()
    report[name] = Math.round(time - previous)
    previous = time
    sampleHeap()
  }
  const buffer = await file.arrayBuffer()
  mark('read')
  const decoder = new TextDecoder()
  const markdown = decoder.decode(buffer)
  mark('decode')
  const retained = Array.from({ length: drafts - 1 }, () => decoder.decode(buffer))
  const container = () => document.querySelector('.mu-container')
  const busy = () => container().hasAttribute('aria-busy')
  const start = performance.now()
  previous = start
  await request('open', { markdown })
  mark('open')
  const model = performance.getEntriesByName('muyu-model', 'measure').at(-1)
  if (model) report.model = Math.round(model.duration)
  if (!busy()) report.mounted = report.open
  else {
    const observer = new MutationObserver(() => {
      if (busy()) return
      report.mounted = Math.round(performance.now() - start)
      observer.disconnect()
    })
    observer.observe(container(), { attributes: true, attributeFilter: ['aria-busy'] })
  }
  await frame()
  mark('paint')
  if (!container().firstElementChild.getBoundingClientRect().height) throw new Error('Empty first frame')
  report.initialBlocks = container().childElementCount
  report.pendingAtInput = busy()
  await command('focus')
  await command('insertText', { text: '新' })
  await frame()
  mark('edit')
  report.pendingAtSnapshot = busy()
  const snapshot = await request('snapshot')
  mark('snapshot')
  const outline = await command('outline')
  mark('outline')
  const copy = await command('export', { revision: snapshot.revision })
  mark('export')
  let lastFrame = performance.now()
  let gap = 0
  const observe = () => {
    const time = performance.now()
    gap = Math.max(gap, time - lastFrame)
    lastFrame = time
    sampleHeap()
    if (busy()) requestAnimationFrame(observe)
  }
  requestAnimationFrame(observe)
  const result = await command('search', { query: '结尾🌱' })
  mark('search')
  report.searchGap = Math.round(Math.max(gap, performance.now() - lastFrame))
  await command('search', { query: '' })
  await command('jump', { id: outline.items.at(-1).id })
  await frame()
  mark('jump')
  report.blocks = container().childElementCount
  report.elements = document.getElementsByTagName('*').length
  report.headings = outline.items.length
  report.total = Math.round(performance.now() - start)
  let saved = await request('snapshot')
  const expected = sample === 'taskStart' ? markdown.replace('开头', '新开头') : '新' + markdown
  if (result.count !== 1 || snapshot.markdown !== expected
    || copy.markdown !== snapshot.markdown || saved.markdown !== snapshot.markdown || outline.items.at(-1)?.text !== '终点'
    || retained.some(draft => draft !== markdown) || busy())
    throw new Error('Incomplete document')
  if (sample === 'handoff') {
    previous = performance.now()
    const hits = await command('search', { query: '石桥' })
    mark('highlight')
    const replacement = '渡口🌿'
    await command('replace', { replacement, all: true })
    mark('replace')
    await command('search', { query: '' })
    const changed = await request('snapshot')
    await command('undo')
    saved = await request('snapshot')
    mark('verifyUndo')
    if (hits.count !== 6000 || changed.markdown !== snapshot.markdown.replaceAll('石桥', replacement)
      || saved.markdown !== snapshot.markdown)
      throw new Error('Incomplete replacement or undo')

    container().querySelector('h2 [aria-expanded="true"]').click()
    previous = performance.now()
    await command('mode', { mode: 'source' })
    mark('sourceOpen')
    document.querySelector('textarea').setSelectionRange(0, 0)
    await command('insertText', { text: '春' })
    mark('sourceEdit')
    await command('mode', { mode: 'edit' })
    mark('sourceReturn')
    report.pendingAfterSource = busy()
    const edited = await request('snapshot')
    previous = performance.now()
    await command('undo')
    mark('sourceUndo')
    const undone = await request('snapshot')
    previous = performance.now()
    await command('redo')
    mark('sourceRedo')
    saved = await request('snapshot')
    if (edited.markdown !== '春' + expected || undone.markdown !== expected || saved.markdown !== edited.markdown)
      throw new Error('Incomplete source edit, undo or redo')
  }
  await request('close', { revision: saved.revision })
  unmount()
  return report
}

const browser = await chromium.launch({ args: ['--enable-precise-memory-info'] })
try {
  for (const sample of names) {
    assert(Object.hasOwn(samples, sample), 'Unknown sample ' + sample)
    const prefix = sample === 'taskStart' ? '' : '开头\n\n'
    const markdown = prefix + samples[sample]().trimEnd() + '\n\n## 终点\n\n结尾🌱\n'
    const extra = target - Buffer.byteLength(markdown)
    assert(!target || extra >= 0, 'TARGET_BYTES is smaller than ' + sample)
    const text = extra > 2
      ? markdown.replace('## 终点', 'x'.repeat(extra - 2) + '\n\n## 终点')
      : markdown.replace('开头', '开头' + 'x'.repeat(Math.max(0, extra)))
    const page = await browser.newPage({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true })
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      const path = url.pathname.slice(1)
      if (url.origin !== origin || !Object.hasOwn(manifest.assets, path)) throw new Error('Unexpected resource ' + path)
      return route.fulfill({ path: resolve(directory, path) })
    })
    const start = performance.now()
    await page.goto(origin + '/' + manifest.entry)
    const pageMs = Math.round(performance.now() - start)
    for (const phase of ['cold', 'warm']) {
      const timings = await page.evaluate(measure, { text, drafts, sample })
      console.log(JSON.stringify({
        version: manifest.version, digest: manifest.digest, chromium: browser.version(),
        sample, phase, drafts, bytes: Buffer.byteLength(text), ...(phase === 'cold' && { pageMs }), ...timings,
      }))
    }
    await page.close()
  }
} finally {
  await browser.close()
}
