import { webview } from '@kit.ArkWeb'
import { UIUtils } from '@kit.ArkUI'
import { util } from '@kit.ArkTS'
import { Command, EditorSession } from '../EditorSession'
import { BOOTSTRAP, CONNECT, ENTRY, OfflinePage, ORIGIN } from '../OfflinePage'

@Entry
@Component
struct Index {
  @State private session: EditorSession = new EditorSession('')
  @State private webId: number = 0
  @State private preview: boolean = false
  @State private failure: string = ''
  @State private recovered: boolean = false
  private controller: webview.WebviewController = new webview.WebviewController()
  private port?: webview.WebMessagePort
  private page?: OfflinePage
  private generation: number = 0
  private connecting: boolean = false
  private lastExit: number = 0

  aboutToAppear(): void {
    this.open()
  }

  onPageHide(): void {
    this.session.snapshot('backup')
  }

  onPageShow(): void {
    if (this.session.copiedRevision !== this.session.revision) this.session.snapshot('backup')
  }

  onBackPress(): boolean {
    if (!this.preview) return false
    this.preview = false
    return true
  }

  aboutToDisappear(): void {
    this.release()
  }

  private readText(name: string): string {
    const resources = this.getUIContext().getHostContext()!.resourceManager
    return util.TextDecoder.create('utf-8').decodeToString(resources.getRawFileContentSync(name))
  }

  private open(): void {
    this.release()
    this.preview = false
    this.failure = ''
    try {
      if (!this.page) {
        this.session = new EditorSession(this.readText('roundtrip.md'))
        this.page = new OfflinePage(this.readText('editor/manifest.json'))
      } else {
        this.session = new EditorSession(this.session.markdown)
        this.controller = new webview.WebviewController()
      }
      this.webId = this.generation
      this.session.start((raw: string) => this.port!.postMessageEvent(raw), (event) => {
        if (event === 'preview') {
          this.preview = true
        } else if (event === 'closed') {
          this.recovered = false
          this.open()
        } else {
          this.fail(this.session.problem)
        }
      })
    } catch {
      this.fail('无法打开离线资源')
    }
  }

  private release(): void {
    // Invalidate callbacks without scheduling an ArkUI update during aboutToDisappear.
    this.generation++
    UIUtils.getTarget(this.session).dispose()
    this.connecting = false
    try {
      this.port?.close()
    } catch {
      // The renderer may have exited before the port could be closed.
    }
    this.port = undefined
  }

  private fail(reason: string): void {
    this.release()
    this.preview = false
    this.failure = reason
  }

  private renderExited(): void {
    const now = Date.now()
    if (now - this.lastExit < 30000) {
      this.fail('渲染进程连续退出')
      return
    }
    this.lastExit = now
    this.recovered = true
    this.open()
  }

  private focus(): void {
    if (!this.session.canRequest('focus')) return
    try {
      this.controller.requestFocus()
      this.session.command('focus')
    } catch {
      this.session.problem = '无法聚焦，请轻触正文'
    }
  }

  private async connect(id: number): Promise<void> {
    if (id !== this.generation || this.connecting) return
    this.connecting = true
    try {
      await this.controller.runJavaScript(BOOTSTRAP)
      if (id !== this.generation || this.controller.getUrl() !== ENTRY) return
      const ports = this.controller.createWebMessagePorts()
      this.port = ports[0]
      this.port.onMessageEvent((data) => {
        if (id === this.generation && typeof data === 'string') this.session.receive(data)
      })
      this.controller.postMessage(CONNECT, [ports[1]], ORIGIN)
    } catch {
      if (id === this.generation) this.fail('无法连接编辑器')
    }
  }

  private intercept(request?: WebResourceRequest): WebResourceResponse {
    const response = new WebResourceResponse()
    const asset = request && this.page?.resolve(request.getRequestUrl(), request.getRequestMethod(), request.isMainFrame())
    if (asset) {
      response.setResponseCode(200)
      response.setReasonMessage('OK')
      response.setResponseMimeType(asset.mime)
      if (asset.mime.startsWith('text/')) response.setResponseEncoding('utf-8')
      response.setResponseData($rawfile(asset.path))
    } else {
      response.setResponseCode(404)
      response.setReasonMessage('Not Found')
      response.setResponseMimeType('text/plain')
      response.setResponseData('Not Found')
    }
    return response
  }

  private status(): string {
    if (this.failure) return this.page ? this.failure + ' · 仅显示本机副本' : this.failure
    if (!this.session.active) return '正在打开离线编辑器…'
    if (this.session.composing) return '输入法组词中，请先确认候选词'
    if (this.session.problem) return this.session.problem
    if (this.preview) return 'Markdown 副本 · r' + this.session.copiedRevision
    if (this.recovered && this.session.copiedRevision < 0) return '已恢复副本，最近输入可能丢失'
    if (this.session.copiedRevision === this.session.revision) return '已取回副本 · r' + this.session.revision
    return this.session.revision === 0 ? '离线编辑' : '等待取稿 · r' + this.session.revision
  }

  @Builder
  action(label: string, run: () => void, command?: Command) {
    Button(label)
      .type(ButtonType.Normal)
      .borderRadius(8)
      .fontSize(15)
      .fontColor('#115E59')
      .backgroundColor('#E6F4F1')
      .height(40)
      .padding({ left: 4, right: 4 })
      .layoutWeight(1)
      .enabled(this.preview || this.failure !== '' || this.session.canRequest(command))
      .focusOnTouch(false)
      .onClick(run)
  }

  build() {
    Column() {
      Row({ space: 6 }) {
        Text('Muya').fontSize(19).fontWeight(FontWeight.Bold).fontColor('#115E59')
        if (this.failure) {
          this.action(this.page ? '从副本重试' : '重新加载', () => this.open())
        } else if (this.preview) {
          this.action('返回编辑', () => { this.preview = false })
        } else {
          this.action('聚焦', () => this.focus(), 'focus')
          this.action('撤销', () => this.session.command('undo'), 'undo')
          this.action('重做', () => this.session.command('redo'), 'redo')
          this.action('取稿', () => this.session.snapshot('preview'))
          this.action('重建', () => this.session.snapshot('reopen'))
        }
      }.width('100%').padding({ top: 8, left: 12, right: 12 })
      Row({ space: 8 }) {
        Text(this.status()).fontSize(13).fontColor('#475569').layoutWeight(1)
        Text(this.page?.digest.slice(0, 8) ?? '').fontSize(12).fontFamily('monospace').fontColor('#64748B')
      }.width('100%').padding({ left: 14, right: 14, top: 6, bottom: 8 })
      Divider()
      Stack() {
        if (!this.failure) {
          ForEach([this.webId], (id: number) => {
            Web({ src: ENTRY, controller: this.controller })
              .width('100%').height('100%')
              .visibility(this.preview ? Visibility.Hidden : Visibility.Visible)
              .javaScriptAccess(true)
              .fileAccess(false)
              .multiWindowAccess(false)
              .keyboardAvoidMode(WebKeyboardAvoidMode.RESIZE_CONTENT)
              .onLoadIntercept((event) => {
                return id !== this.generation || this.connecting || !event?.data.isMainFrame() ||
                  event.data.getRequestUrl() !== ENTRY
              })
              .onInterceptRequest((event) => this.intercept(event?.request))
              .onPageEnd((event) => {
                if (event?.url === ENTRY) this.connect(id)
              })
              .onErrorReceive((event) => {
                if (id === this.generation && event?.request.isMainFrame() && event.request.getRequestUrl() === ENTRY) {
                  this.fail('离线页加载失败')
                }
              })
              .onRenderExited(() => {
                if (id === this.generation) this.renderExited()
              })
          }, (id: number) => id.toString())
        }
        if (this.preview || this.failure) {
          Scroll() {
            Text(this.session.markdown)
              .width('100%')
              .padding(16)
              .fontFamily('monospace')
              .fontSize(16)
              .fontColor('#1E293B')
              .copyOption(CopyOptions.LocalDevice)
          }.width('100%').height('100%').align(Alignment.TopStart)
        }
      }.width('100%').layoutWeight(1)
    }.width('100%').height('100%').backgroundColor(Color.White)
  }
}
