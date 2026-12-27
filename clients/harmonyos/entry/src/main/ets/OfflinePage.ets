export const ORIGIN = 'https://muyu.invalid'
export const ENTRY = ORIGIN + '/index.html'
export const CONNECT = 'muyu:connect'

// Only this fixed adapter is evaluated. All document data travels over the port.
export const BOOTSTRAP = `
(() => {
  if (window !== top || location.href !== '${ENTRY}') return false
  function connect(event) {
    if (event.data !== '${CONNECT}' || event.ports.length !== 1) return
    window.removeEventListener('message', connect)
    const port = event.ports[0]
    function mount() {
      const dispose = window.muyu.mount({
        send: raw => port.postMessage(raw),
        listen(receive) {
          port.onmessage = message => receive(message.data)
          return () => { port.onmessage = null }
        }
      })
      window.addEventListener('pagehide', () => {
        dispose()
        port.close()
      }, { once: true })
    }
    if (window.muyu) mount()
    else window.addEventListener('muyu-ready', mount, { once: true })
  }
  window.addEventListener('message', connect)
  return true
})()`

interface Manifest {
  digest: string
  assets: Record<string, string>
}

const types: Record<string, string> = {
  'html': 'text/html', 'js': 'text/javascript', 'css': 'text/css',
  'woff': 'font/woff', 'woff2': 'font/woff2', 'ttf': 'font/ttf', 'png': 'image/png'
}

export interface Asset {
  path: string
  mime: string
}

export class OfflinePage {
  readonly digest: string
  private files: Set<string>

  constructor(manifest: string) {
    const bundle = JSON.parse(manifest) as Manifest
    this.files = new Set(Object.keys(bundle.assets))
    if (!this.files.has('index.html') || !bundle.digest) throw new Error('Missing editor assets')
    this.digest = bundle.digest
  }

  resolve(url: string, method: string, main: boolean): Asset | undefined {
    if (method !== 'GET' || !url.startsWith(ORIGIN + '/')) return undefined
    const name = url.substring(ORIGIN.length + 1)
    if (main !== (url === ENTRY) || !this.files.has(name)) return undefined
    const mime = types[name.substring(name.lastIndexOf('.') + 1)]
    if (!mime) return undefined
    return { path: 'editor/' + name, mime }
  }
}
