package dev.muyu.android

import android.annotation.SuppressLint
import android.content.Context
import android.view.KeyEvent
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

private const val ORIGIN = "https://appassets.androidplatform.net"
private const val BASE = "$ORIGIN/assets/editor/"
private const val PAGE = "${BASE}index.html"

// Only this fixed adapter runs as script. Both directions carry JSON as message data.
private const val MOUNT = """
    (() => {
        if (window !== window.top || location.href !== '$PAGE') return;
        // Some providers support web messaging but lack APIs used to open Markdown.
        if (!Element.prototype.replaceChildren || !Array.prototype.at || !Object.hasOwn) return false;
        const host = window.MuyuHost;
        const mount = () => window.muyu.mount({
            send: raw => host.postMessage(raw),
            listen(receive) {
                host.onmessage = event => receive(event.data);
                return () => { host.onmessage = null; };
            }
        });
        if (window.muyu) mount();
        else window.addEventListener('muyu-ready', mount, {once: true});
    })()
"""

internal class EditorPage(
    context: Context,
    changed: (Boolean) -> Unit,
    private val command: (String) -> Boolean,
    private val failed: (EditorPage, Int) -> Unit,
) : WebViewClient() {
    val port = EditorPort(changed)
    val view = object : WebView(context) {
        override fun dispatchKeyEvent(event: KeyEvent): Boolean {
            // Consume the initial Tab before Android moves focus to the toolbar.
            // Let Muya place the caret and handle subsequent indentation itself.
            if (!disposed && event.keyCode == KeyEvent.KEYCODE_TAB && event.action == KeyEvent.ACTION_DOWN &&
                event.hasNoModifiers() && !onCheckIsTextEditor() && command("focus")) return true
            return super.dispatchKeyEvent(event)
        }
    }
    private val assets = WebViewAssetLoader.Builder()
        .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context))
        .build()
    private var mounted = false
    private var disposed = false

    @SuppressLint("SetJavaScriptEnabled")
    fun load() {
        view.isSaveEnabled = false
        view.settings.apply {
            javaScriptEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            blockNetworkLoads = true
        }
        view.webViewClient = this
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(view, "MuyuHost", setOf(ORIGIN)) {
                sender, message, origin, mainFrame, reply ->
                if (!disposed && mainFrame && origin.toString() == ORIGIN && sender.url == PAGE &&
                    message.type == WebMessageCompat.TYPE_STRING) {
                    message.data?.let { port.receive(it, reply::postMessage) }
                }
            }
            view.loadUrl(PAGE)
        } else {
            failed(this, R.string.unavailable)
        }
    }

    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
        val url = request.url.toString()
        if (request.method == "GET" && (url == PAGE ||
                (!request.isForMainFrame && url.startsWith("${BASE}assets/")))) {
            assets.shouldInterceptRequest(request.url)?.let { return it }
        }
        return WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), null)
    }

    override fun onPageFinished(view: WebView, url: String) {
        if (url == PAGE && !disposed && !mounted) {
            mounted = true
            view.evaluateJavascript(MOUNT) { result ->
                if (!disposed && result == "false") failed(this, R.string.unavailable)
            }
        }
    }

    override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
        if (!disposed && request.isForMainFrame) failed(this, R.string.load_error)
    }

    override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, error: WebResourceResponse) {
        if (!disposed && request.isForMainFrame) failed(this, R.string.load_error)
    }

    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
        if (!disposed) failed(this, R.string.renderer_gone)
        return true
    }

    fun destroy() {
        disposed = true
        port.dispose()
        view.destroy()
    }
}
