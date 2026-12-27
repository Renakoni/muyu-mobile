import UIKit
import WebKit

final class EditorViewController: UIViewController {
    private let content = UIView()
    private let status = UILabel()
    let focus = UIButton(type: .system)
    private let undo = UIButton(type: .system)
    private let redo = UIButton(type: .system)
    private let preview = UIButton(type: .system)
    let reopen = UIButton(type: .system)

    private(set) var webView: WKWebView?
    private(set) var session = EditorSession(markdown: "")
    private var active = true
    private var recovering = false
    private var checkpoint: Task<Void, Never>?
    private var timeout: Task<Void, Never>?

    override func viewDidLoad() {
        super.viewDidLoad()
        layoutEditor()
        guard let sample = Bundle.main.url(forResource: "roundtrip", withExtension: "md"),
              let markdown = try? String(contentsOf: sample, encoding: .utf8) else {
            status.text = "找不到共用样稿，无法打开"
            return
        }
        session = EditorSession(markdown: markdown)
        start()
    }

    private func start() {
        detach()
        do {
            let view = try EditorBridge(host: self).makeWebView()
            webView = view
            show(view)
            status.text = recovering ? "正在恢复内存副本…" : "正在打开离线编辑器…"
            updateButtons()
            watchForTimeout()
            view.load(URLRequest(url: EditorAssets.entry))
        } catch {
            fail("缺少离线资源或清单无效")
        }
    }

    private func detach() {
        timeout?.cancel()
        checkpoint?.cancel()
        checkpoint = nil
        webView?.navigationDelegate = nil
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "muyu")
        webView?.stopLoading()
        webView?.removeFromSuperview()
        webView = nil
        session = EditorSession(markdown: session.markdown)
    }

    func recover() {
        guard !recovering else { return fail("内容进程再次退出") }
        recovering = true
        if active {
            start()
        } else {
            // Let the system reclaim the process while the scene is inactive.
            detach()
            status.text = "回到前台后恢复内存副本"
            updateButtons()
        }
    }

    func fail(_ reason: String) {
        recovering = false
        detach()
        status.text = reason + " · 仅显示最近副本"
        show(markdownView())
        updateButtons()
    }

    func setActive(_ value: Bool) {
        guard active != value else { return }
        active = value
        if active && recovering && webView == nil { return start() }
        guard webView != nil else { return }
        if !active {
            timeout?.cancel()
            checkpoint?.cancel()
            checkpoint = nil
            handle(session.snapshot(.automatic))
        } else if !session.isOpen || session.pending != nil {
            watchForTimeout()
        } else {
            scheduleCheckpoint()
        }
    }

    func receive(_ raw: String) {
        handle(session.receive(raw))
    }

    private func handle(_ event: EditorSession.Event?) {
        guard let event else { return }
        if session.pending == nil { timeout?.cancel() }
        switch event {
        case .send(let request):
            send(request)
        case .opened:
            status.text = recovering ? "已恢复内存副本，最近输入可能丢失" : "轻点正文开始编辑"
        case .changed:
            status.text = session.isComposing ? "组词中，等待确认" : "编辑中"
            scheduleCheckpoint()
        case .completed:
            break
        case .captured:
            if !recovering || session.revision > 0 {
                recovering = false
                status.text = "内存副本 · r\(session.revision)"
            }
        case .preview:
            showPreview()
        case .closed:
            recovering = false
            start()
        case .rejected(let code):
            switch code {
            case "TIMEOUT": status.text = "操作超时，请重试"
            case "COMPOSITION_PENDING": status.text = "请确认组词后重试"
            case "STALE_REVISION": status.text = "正文已更新，请重试"
            default: status.text = "操作未完成 · " + code
            }
        case .failed(let code):
            fail(code == "TIMEOUT" ? "编辑器响应超时" : code)
        }
        updateButtons()
    }

    private func send(_ request: EditorSession.Request) {
        guard let webView, let data = try? JSONEncoder().encode(request) else { return fail("请求编码失败") }
        watchForTimeout()
        let id = request.requestId
        webView.callAsyncJavaScript("window.muyuReceive(raw)",
                                    arguments: ["raw": String(decoding: data, as: UTF8.self)],
                                    in: nil, in: .page) { [weak self, weak webView] result in
            guard let self, let webView, webView === self.webView,
                  self.session.pending?.requestId == id else { return }
            if case .failure(let error) = result {
                if (error as? WKError)?.code == .webContentProcessTerminated {
                    self.recover()
                } else {
                    self.fail("编辑器通信中断")
                }
            }
        }
    }

    private func watchForTimeout() {
        timeout?.cancel()
        guard active else { return }
        timeout = Task { [weak self] in
            try? await Task.sleep(for: .seconds(15))
            guard let self, !Task.isCancelled else { return }
            self.handle(self.session.timedOut())
        }
    }

    // Bound the gap between copies even during continuous typing.
    private func scheduleCheckpoint() {
        guard checkpoint == nil, !session.isComposing else { return }
        checkpoint = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(350))
            guard let self, !Task.isCancelled else { return }
            self.checkpoint = nil
            if self.session.pending != nil && self.active {
                self.scheduleCheckpoint()
            } else {
                self.handle(self.session.snapshot(.automatic))
            }
        }
    }

    private func layoutEditor() {
        view.backgroundColor = .secondarySystemBackground
        let title = UILabel()
        title.font = .preferredFont(forTextStyle: .headline)
        title.setContentHuggingPriority(UILayoutPriority(249), for: .horizontal)
        title.text = "Muya"
        status.font = .preferredFont(forTextStyle: .caption1)
        status.textColor = .secondaryLabel
        status.accessibilityIdentifier = "editorStatus"
        let actions = UIStackView(arrangedSubviews: [title, focus, undo, redo, preview, reopen])
        for (button, command, symbol, label) in [
            (focus, "focus", "keyboard", "聚焦"),
            (undo, "undo", "arrow.uturn.backward", "撤销"),
            (redo, "redo", "arrow.uturn.forward", "重做"),
        ] {
            button.setImage(UIImage(systemName: symbol), for: .normal)
            button.accessibilityLabel = label
            button.addAction(UIAction { [weak self] _ in
                guard let self else { return }
                self.handle(self.session.command(command))
            }, for: .touchUpInside)
        }
        preview.setTitle("原文", for: .normal)
        preview.addAction(UIAction { [weak self] _ in
            guard let self else { return }
            self.handle(self.session.snapshot(.preview))
        }, for: .touchUpInside)
        reopen.addAction(UIAction { [weak self] _ in
            guard let self else { return }
            if self.webView == nil {
                self.start()
            } else {
                self.handle(self.session.snapshot(.reopen))
            }
        }, for: .touchUpInside)
        for button in [focus, undo, redo, preview, reopen] {
            button.widthAnchor.constraint(greaterThanOrEqualToConstant: 44).isActive = true
            button.isEnabled = false
        }

        let safe = view.safeAreaLayoutGuide
        for item in [actions, status, content] {
            item.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(item)
        }
        NSLayoutConstraint.activate([
            actions.topAnchor.constraint(equalTo: safe.topAnchor),
            actions.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 16),
            actions.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -8),
            actions.heightAnchor.constraint(equalToConstant: 44),
            status.leadingAnchor.constraint(equalTo: actions.leadingAnchor),
            status.trailingAnchor.constraint(equalTo: actions.trailingAnchor),
            status.topAnchor.constraint(equalTo: actions.bottomAnchor),
            content.topAnchor.constraint(equalTo: status.bottomAnchor, constant: 8),
            content.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
            content.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
            content.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor),
        ])
    }

    private func updateButtons() {
        let enabled = webView != nil && session.canRequest
        focus.isEnabled = enabled && session.commands.contains("focus")
        undo.isEnabled = enabled && session.commands.contains("undo")
        redo.isEnabled = enabled && session.commands.contains("redo")
        preview.isEnabled = enabled
        reopen.isEnabled = enabled || (webView == nil && !recovering)
        reopen.setTitle(webView == nil ? "重试" : "重开", for: .normal)
    }

    private func show(_ child: UIView) {
        content.subviews.forEach { $0.removeFromSuperview() }
        child.frame = content.bounds
        child.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        content.addSubview(child)
    }

    private func markdownView() -> UITextView {
        let text = UITextView()
        text.isEditable = false
        text.font = .monospacedSystemFont(ofSize: 15, weight: .regular)
        text.textContainerInset = UIEdgeInsets(top: 16, left: 12, bottom: 16, right: 12)
        text.text = session.markdown
        return text
    }

    private func showPreview() {
        let preview = UIViewController()
        preview.title = "Markdown · r\(session.revision)"
        preview.view = markdownView()
        preview.navigationItem.rightBarButtonItem = UIBarButtonItem(systemItem: .done, primaryAction: UIAction {
            [weak preview] _ in preview?.dismiss(animated: true)
        })
        present(UINavigationController(rootViewController: preview), animated: true)
    }
}
