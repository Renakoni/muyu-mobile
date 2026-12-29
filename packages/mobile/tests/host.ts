import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test as base, type Page } from '@playwright/test'

const bundle = resolve('../../dist/editor')
const { assets } = JSON.parse(readFileSync(resolve(bundle, 'manifest.json'), 'utf8'))
export const origin = 'https://editor.test'

// A native asset loader only serves packaged files. Never fetch a missing asset.
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      const file = url.pathname.slice(1)
      if (url.origin !== origin || !Object.hasOwn(assets, file)) {
        throw new Error('Request outside the offline bundle: ' + url.href)
      }
      return route.fulfill({ path: resolve(bundle, file) })
    })
    await use(page)
  },
})

export async function connect(page: Page) {
  return page.evaluateHandle(() => {
    const messages: Record<string, unknown>[] = []
    const replies = new Map<number, (message: Record<string, unknown>) => void>()
    let receive: ((raw: string) => void) | undefined
    window.muyu!.mount({
      send: raw => {
        const message = JSON.parse(raw)
        messages.push(message)
        replies.get(message.requestId)?.(message)
        replies.delete(message.requestId)
      },
      listen(listener) {
        receive = listener
        return () => { receive = undefined }
      },
    })
    const { protocol, instanceId } = messages[0]
    let requestId = 0
    function request(type: string, fields = {}) {
      const count = messages.length
      receive!(JSON.stringify({ protocol, instanceId, requestId: ++requestId, type, ...fields }))
      return messages.length > count ? messages.at(-1) : undefined
    }
    function commandAsync(command: string, args = {}) {
      return new Promise<Record<string, unknown>>(resolve => {
        replies.set(requestId + 1, resolve)
        request('command', { command, ...args })
      })
    }
    return {
      instanceId,
      messages,
      request,
      commandAsync,
      connected: () => Boolean(receive),
      firstSettledChange: () => messages.find(m => m.type === 'changed' && !m.pendingComposition),
      command(command: string, args = {}) {
        return request('command', { command, ...args })
      },
      export(revision: number, print = false) {
        return commandAsync('export', { revision, print })
      },
    }
  })
}

export async function open(page: Page, markdown: string, options = {}) {
  await page.goto(origin + '/index.html')
  const host = await connect(page)
  await host.evaluate((h, fields) => {
    const reply = h.request('open', fields)
    if (reply?.type !== 'result') throw new Error(String(reply?.code))
  }, { markdown, ...options })
  return host
}
