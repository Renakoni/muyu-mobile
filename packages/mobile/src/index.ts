import { muyuProtocol as protocol } from '../package.json'
import { CommandError } from './commands'
import { commands, openEditor } from './session'

export { openEditor }
export type { EditorState, Snapshot } from './session'

export interface HostPort {
  send(message: string): void
  listen(receive: (message: string) => void): () => void
}

const mounted = new WeakSet<HTMLElement>()

export function mount(root: HTMLElement, port: HostPort): () => void {
  if (mounted.has(root)) throw new Error('Editor already mounted')
  const instanceId = crypto.getRandomValues(new Uint32Array(4)).join('-')
  let editor: ReturnType<typeof openEditor> | undefined
  let lastRequestId = 0
  let sampledRevision: number | undefined
  let disposed = false

  function send(type: string, fields: object = {}) {
    port.send(JSON.stringify({ protocol, instanceId, type, ...fields }))
  }

  function receive(raw: string) {
    if (disposed) return
    let message: unknown
    try {
      message = JSON.parse(raw)
    } catch {
      return send('error', { code: 'INVALID_JSON' })
    }
    if (!message || typeof message !== 'object' || !('instanceId' in message)
      || message.instanceId !== instanceId) return
    const { requestId, type, protocol: version, markdown, imageBase, locale, command, revision } = message as Record<string, unknown>
    if (typeof requestId !== 'number' || !Number.isSafeInteger(requestId) || requestId <= lastRequestId) {
      return send('error', { code: 'INVALID_REQUEST_ID' })
    }
    lastRequestId = requestId
    const fail = (code: string) => send('error', { requestId, code })
    if (version !== protocol) return fail('UNSUPPORTED_PROTOCOL')

    try {
      if (type === 'open') {
        if (editor) return fail('ALREADY_OPEN')
        if (typeof markdown !== 'string') return fail('INVALID_MARKDOWN')
        if (locale !== undefined && typeof locale !== 'string') return fail('INVALID_ARGUMENT')
        if (imageBase !== undefined && (typeof imageBase !== 'string' || !/^\/muyu-images\/[\w-]+\/$/.test(imageBase)))
          return fail('INVALID_ARGUMENT')
        editor = openEditor(root, markdown, state => send('changed', state), send, imageBase, locale)
      } else if (!editor) {
        return fail('NOT_OPEN')
      } else if (type === 'snapshot') {
        sampledRevision = undefined
        const snapshot = editor.snapshot()
        send('result', { requestId, ...snapshot })
        if (!snapshot.pendingComposition) sampledRevision = snapshot.revision
        return
      } else if (type === 'command') {
        if (typeof command !== 'string' || !commands.includes(command)) return fail('UNSUPPORTED_COMMAND')
        const result = editor.command(command, message as Record<string, unknown>)
        if (result instanceof Promise) {
          void result.then(
            fields => { if (!disposed) send('result', { requestId, ...fields }) },
            error => { if (!disposed) fail(error instanceof CommandError ? error.message : 'EDITOR_ERROR') },
          )
          return
        }
        return send('result', { requestId, ...result })
      } else if (type === 'close') {
        const current = editor.snapshot()
        if (current.pendingComposition) return fail('COMPOSITION_PENDING')
        if (revision !== current.revision || revision !== sampledRevision) return fail('STALE_REVISION')
        unmount()
      } else {
        return fail('UNSUPPORTED_REQUEST')
      }
      send('result', { requestId })
    } catch (error) {
      fail(error instanceof CommandError ? error.message : 'EDITOR_ERROR')
    }
  }

  const stop = port.listen(receive)
  function unmount() {
    if (disposed) return
    disposed = true
    stop()
    editor?.destroy()
    mounted.delete(root)
  }

  mounted.add(root)
  try {
    send('ready', { commands })
  } catch (error) {
    unmount()
    throw error
  }
  return unmount
}
