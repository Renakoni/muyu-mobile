import Foundation

struct EditorAssets: Decodable, Sendable {
    static let scheme = "muyu"
    static let host = "editor"
    private static let prefix = "\(scheme)://\(host)/"
    static let entry = URL(string: prefix + "index.html")!

    let digest: String
    let assets: [String: String]

    // Match the encoded URL verbatim. Never resolve user-supplied paths on disk.
    func resource(for url: URL) -> (path: String, mime: String, hash: String)? {
        guard url.absoluteString.hasPrefix(Self.prefix) else { return nil }
        let path = String(url.absoluteString.dropFirst(Self.prefix.count))
        guard let hash = assets[path] else { return nil }
        if path == "index.html" { return (path, "text/html", hash) }
        let parts = path.split(separator: "/", omittingEmptySubsequences: false)
        guard parts.count == 2, parts[0] == "assets" else { return nil }

        let mime: String
        switch url.pathExtension {
        case "js": mime = "text/javascript"
        case "css": mime = "text/css"
        case "png": mime = "image/png"
        case "ttf": mime = "font/ttf"
        case "woff": mime = "font/woff"
        case "woff2": mime = "font/woff2"
        default: return nil
        }
        return (path, mime, hash)
    }
}
