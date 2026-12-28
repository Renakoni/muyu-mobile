export type Command = 'focus' | 'undo' | 'redo'
type Action = Command | 'open' | 'backup' | 'preview' | 'reopen' | 'close'
type Event = 'preview' | 'closed' | 'failed'

interface Request {
  protocol: number
  instanceId: string
  requestId: number
  type: string
  command?: string
  markdown?: string
  revision?: number
}

interface Message {
  protocol: number
  instanceId: string
  type: string
  requestId?: number
  commands?: string[]
  revision?: number
  pendingComposition?: boolean
  markdown?: string
  code?: string
}

// One session per Web component. Serialize requests so a snapshot has exactly one purpose.
export class EditorSession {
  markdown: string
  revision: number = 0
  copiedRevision: number = -1
  composing: boolean = false
  active: boolean = false
  problem: string = ''
  private commands: string[] = []
  private instance: string = ''
  private sequence: number = 0
  private pending?: Action
  private timeout: number = -1
  private backup: number = -1
  private post?: (raw: string) => void
  private notify?: (event: Event) => void

  constructor(markdown: string) {
    this.markdown = markdown
  }

  start(post: (raw: string) => void, notify: (event: Event) => void): void {
    this.post = post
    this.notify = notify
    this.waitForReply(15000, '离线页启动超时')
  }

  dispose(): void {
    this.cancelTimeout()
    if (this.backup !== -1) {
      clearTimeout(this.backup)
      this.backup = -1
    }
    this.active = false
    this.post = undefined
    this.notify = undefined
  }

  canRequest(command?: Command): boolean {
    return this.active && !this.pending && !this.composing && (!command || this.commands.includes(command))
  }

  command(command: Command): void {
    if (this.canRequest(command)) this.request(command)
  }

  snapshot(action: 'backup' | 'preview' | 'reopen'): void {
    if (!this.canRequest()) return
    this.request(action)
  }

  private cancelTimeout(): void {
    if (this.timeout === -1) return
    clearTimeout(this.timeout)
    this.timeout = -1
  }

  private waitForReply(delay: number, reason: string): void {
    this.cancelTimeout()
    this.timeout = setTimeout(() => {
      this.timeout = -1
      this.fail(reason)
    }, delay)
  }

  // A continuous stream of edits must not keep postponing the next recovery point.
  private backupSoon(): void {
    if (this.backup !== -1 || this.composing || this.copiedRevision === this.revision) return
    this.backup = setTimeout(() => {
      this.backup = -1
      if (this.pending) this.backupSoon()
      else if (this.copiedRevision !== this.revision) this.snapshot('backup')
    }, 350)
  }

  private request(action: Action): void {
    const message: Request = {
      protocol: 1, instanceId: this.instance, requestId: ++this.sequence, type: action
    }
    if (action === 'open') {
      message.markdown = this.markdown
    } else if (action === 'close') {
      message.revision = this.copiedRevision
    } else if (action === 'focus' || action === 'undo' || action === 'redo') {
      message.type = 'command'
      message.command = action
    } else {
      message.type = 'snapshot'
    }
    this.pending = action
    this.waitForReply(5000, '编辑器响应超时')
    try {
      this.post!(JSON.stringify(message))
    } catch {
      this.fail('消息发送失败')
    }
  }

  private fail(reason: string): void {
    this.cancelTimeout()
    this.problem = reason
    // After a missing close reply the page may already have released the editor.
    if (!this.active || this.pending === 'close') {
      this.notify?.('failed')
    }
    this.pending = undefined
  }

  receive(raw: string): void {
    if (!this.post) return
    let message: Message
    try {
      message = JSON.parse(raw) as Message
    } catch {
      return this.fail('编辑器消息无效')
    }
    if (!message || typeof message.instanceId !== 'string' || !message.instanceId) return
    if (!this.instance) {
      if (message.type !== 'ready') return
      if (message.protocol !== 1 || !Array.isArray(message.commands)) {
        return this.fail('编辑器协议不兼容')
      }
      this.instance = message.instanceId
      this.commands = message.commands
      return this.request('open')
    }
    if (message.instanceId !== this.instance || message.protocol !== 1) return
    if (message.type === 'changed') {
      if (this.changed(message)) this.backupSoon()
      return
    }
    const action = this.pending
    if (!action || message.requestId !== this.sequence) return
    if (message.type === 'error') {
      if (message.code === 'STALE_REVISION' || message.code === 'COMPOSITION_PENDING') {
        this.pending = undefined
        return this.fail('文稿仍在变化，请完成输入后重试')
      }
      return this.fail('编辑器请求失败')
    }
    if (message.type !== 'result') return
    this.cancelTimeout()
    this.pending = undefined
    this.problem = ''
    if (action === 'open') {
      this.active = true
    } else if (action === 'close') {
      this.active = false
      this.notify?.('closed')
    } else if (action === 'backup' || action === 'preview' || action === 'reopen') {
      if (this.composing || typeof message.markdown !== 'string' || !this.changed(message) || message.pendingComposition) {
        return this.fail('未取得完整快照，仍保留上次副本')
      }
      this.markdown = message.markdown
      this.copiedRevision = this.revision
      if (action === 'preview') this.notify?.('preview')
      if (action === 'reopen') this.request('close')
    }
  }

  private changed(message: Message): boolean {
    const revision = message.revision
    if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < this.revision ||
      typeof message.pendingComposition !== 'boolean') return false
    this.revision = revision
    this.composing = message.pendingComposition
    return true
  }
}
