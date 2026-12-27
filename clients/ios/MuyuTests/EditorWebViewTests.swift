import CryptoKit
import UIKit
import WebKit
import XCTest
@testable import Muyu

final class EditorWebViewTests: XCTestCase {
    func testBundledFilesMatchTheSharedManifest() throws {
        let root = try XCTUnwrap(Bundle.main.resourceURL).appendingPathComponent("editor")
        let data = try Data(contentsOf: root.appendingPathComponent("manifest.json"))
        let manifest = try JSONDecoder().decode(EditorAssets.self, from: data)
        print("Editor digest \(manifest.digest)")
        for (path, expected) in manifest.assets {
            if !path.hasPrefix("licenses/") {
                let url = try XCTUnwrap(URL(string: path, relativeTo: EditorAssets.entry)?.absoluteURL)
                XCTAssertEqual(manifest.resource(for: url)?.path, path)
            }
            let file = try Data(contentsOf: root.appendingPathComponent(path))
            let actual = SHA256.hash(data: file).map { String(format: "%02x", $0) }.joined()
            XCTAssertEqual(actual, expected, path)
        }
    }

    @MainActor
    func testSelectionCompositionAndRecoveryAcrossWebViews() async throws {
        func currentHost() -> EditorViewController? {
            UIApplication.shared.connectedScenes.compactMap {
                ($0.delegate as? SceneDelegate)?.window?.rootViewController as? EditorViewController
            }.first
        }
        try await waitUntil { currentHost() != nil }
        let host = try XCTUnwrap(currentHost())
        try await waitUntil { host.reopen.isEnabled }
        let first = try XCTUnwrap(host.webView)
        let original = host.session.markdown
        host.focus.sendActions(for: .touchUpInside)
        try await waitUntil { host.session.canRequest }
        let focused = try await first.evaluateJavaScript(
            "document.activeElement === document.querySelector('[role=textbox]') && " +
            "getSelection().getRangeAt(0).getBoundingClientRect().height > 0"
        ) as? Bool
        XCTAssertEqual(focused, true)

        let selected = try await first.evaluateJavaScript("""
            (() => {
                const box = document.querySelector('[role=textbox]')
                box.focus()
                getSelection().selectAllChildren(box)
                return getSelection().toString()
            })()
            """) as? String
        XCTAssertTrue(selected?.contains("雨后散步") == true && selected?.contains("下一段") == true)
        host.setActive(false)
        host.setActive(true)
        try await waitUntil { host.session.canRequest }
        let after = try await first.evaluateJavaScript("getSelection().toString()") as? String
        XCTAssertEqual(after, selected)

        // Synthetic events exercise the channel. Marked text needs a real system keyboard.
        _ = try await first.evaluateJavaScript("""
            getSelection().collapseToEnd()
            document.querySelector('[role=textbox]').dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
            """)
        try await waitUntil { host.session.isComposing }
        XCTAssertFalse(host.reopen.isEnabled)
        _ = try await first.evaluateJavaScript("""
            document.querySelector('[role=textbox]').dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
            """)
        try await waitUntil { host.reopen.isEnabled }
        let inserted = try await first.evaluateJavaScript("""
            (() => {
                const box = document.querySelector('[role=textbox]')
                box.focus()
                const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
                while (walker.nextNode()) {
                    if (walker.currentNode.data.startsWith('沿着河岸')) {
                        getSelection().setPosition(walker.currentNode, 2)
                        return document.execCommand('insertText', false, '春天🌱')
                    }
                }
                return false
            })()
            """) as? Bool
        XCTAssertEqual(inserted, true)
        let expected = original.replacingOccurrences(of: "沿着河岸", with: "沿着春天🌱河岸")
        try await waitUntil { host.session.markdown == expected && host.reopen.isEnabled }
        host.reopen.sendActions(for: .touchUpInside)
        try await waitUntil { host.webView !== first && host.session.canRequest }
        XCTAssertEqual(host.session.markdown, expected)
        let next = try XCTUnwrap(host.webView)

        // Simulate the delegate callback. Killing a real WebContent process is a separate device check.
        let bridge = try XCTUnwrap(next.navigationDelegate as? EditorBridge)
        host.setActive(false)
        bridge.webViewWebContentProcessDidTerminate(next)
        XCTAssertNil(host.webView)
        XCTAssertEqual(host.session.markdown, expected)
        host.setActive(true)
        try await waitUntil { host.webView !== next && host.session.canRequest }
        let recovered = try XCTUnwrap(host.webView)
        bridge.webViewWebContentProcessDidTerminate(next)
        XCTAssertTrue(host.webView === recovered)
        let text = try await recovered.evaluateJavaScript("document.querySelector('[role=textbox]').innerText") as? String
        XCTAssertTrue(text?.contains("沿着春天🌱河岸") == true && text?.contains("下一段") == true)

        let current = try XCTUnwrap(recovered.navigationDelegate as? EditorBridge)
        current.webViewWebContentProcessDidTerminate(recovered)
        XCTAssertNil(host.webView)
        XCTAssertEqual(host.session.markdown, expected)
        XCTAssertTrue(host.reopen.isEnabled)
        host.reopen.sendActions(for: .touchUpInside)
        try await waitUntil { host.session.canRequest }
        XCTAssertEqual(host.session.markdown, expected)
    }

    @MainActor
    private func waitUntil(_ condition: () -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(20)
        while !condition() {
            if ContinuousClock.now >= deadline { throw URLError(.timedOut) }
            try await Task.sleep(for: .milliseconds(50))
        }
    }
}
