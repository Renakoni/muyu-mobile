import UIKit
import WebKit

/// WKUserContentController owns this handler for the lifetime of a single page.
@MainActor
final class EditorBridge: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    private weak var host: EditorViewController?
    private var started = false

    init(host: EditorViewController) {
        self.host = host
    }

    func makeWebView() throws -> WKWebView {
        guard let root = Bundle.main.resourceURL,
              let script = Bundle.main.url(forResource: "HostPort", withExtension: "js") else {
            throw URLError(.fileDoesNotExist)
        }
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.setURLSchemeHandler(try EditorSchemeHandler(root: root.appendingPathComponent("editor")),
                                   forURLScheme: EditorAssets.scheme)
        let source = try String(contentsOf: script, encoding: .utf8)
        config.userContentController.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart,
                                                                 forMainFrameOnly: true))
        config.userContentController.add(self, name: "muyu")

        let webView = WKWebView(frame: .zero, configuration: config)
        #if DEBUG
        webView.isInspectable = true
        #endif
        webView.navigationDelegate = self
        webView.allowsLinkPreview = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.keyboardDismissMode = .interactive
        return webView
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard webView === host?.webView, !started, action.targetFrame?.isMainFrame == true,
              action.request.url == EditorAssets.entry, action.navigationType == .other,
              !action.shouldPerformDownload else { return .cancel }
        started = true
        return .allow
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        let frame = message.frameInfo
        let origin = frame.securityOrigin
        guard let host, let webView = host.webView, message.webView === webView,
              message.name == "muyu", frame.isMainFrame, frame.request.url == EditorAssets.entry,
              origin.protocol == EditorAssets.scheme, origin.host == EditorAssets.host, origin.port == 0,
              let raw = message.body as? String else { return }
        host.receive(raw)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        navigationFailed(webView, error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        navigationFailed(webView, error)
    }

    private func navigationFailed(_ webView: WKWebView, _ error: Error) {
        guard let host, webView === host.webView else { return }
        if (error as? WKError)?.code == .webContentProcessTerminated {
            host.recover()
        } else if !host.session.isOpen {
            // A cancelled navigation must never discard a running editor.
            host.fail("离线页加载失败")
        }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if webView === host?.webView { host?.recover() }
    }
}
