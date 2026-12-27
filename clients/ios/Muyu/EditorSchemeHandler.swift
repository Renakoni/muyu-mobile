import CryptoKit
import Foundation
import WebKit

@MainActor
final class EditorSchemeHandler: NSObject, WKURLSchemeHandler {
    private let root: URL
    private let manifest: EditorAssets
    private var tasks: [ObjectIdentifier: Task<Void, Never>] = [:]

    init(root: URL) throws {
        self.root = root
        let data = try Data(contentsOf: root.appendingPathComponent("manifest.json"))
        manifest = try JSONDecoder().decode(EditorAssets.self, from: data)
        super.init()
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard task.request.httpMethod == "GET", let url = task.request.url,
              let asset = manifest.resource(for: url) else {
            task.didFailWithError(URLError(.resourceUnavailable))
            return
        }

        let id = ObjectIdentifier(task)
        let file = root.appendingPathComponent(asset.path)
        tasks[id] = Task {
            defer { tasks[id] = nil }
            do {
                let data = try await Self.read(file, hash: asset.hash)
                guard !Task.isCancelled else { return }
                task.didReceive(URLResponse(url: url, mimeType: asset.mime, expectedContentLength: data.count,
                                            textEncodingName: asset.mime.hasPrefix("text/") ? "utf-8" : nil))
                if !Task.isCancelled { task.didReceive(data) }
                if !Task.isCancelled { task.didFinish() }
            } catch {
                if !Task.isCancelled { task.didFailWithError(URLError(.cannotDecodeContentData)) }
            }
        }
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        tasks.removeValue(forKey: ObjectIdentifier(task))?.cancel()
    }

    private nonisolated static func read(_ file: URL, hash: String) async throws -> Data {
        let data = try Data(contentsOf: file, options: .mappedIfSafe)
        let actual = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
        guard actual == hash else { throw URLError(.cannotDecodeContentData) }
        return data
    }
}
