import XCTest
@testable import Muyu

final class EditorAssetsTests: XCTestCase {
    func testOnlyExactLocalBundleURLsCanResolve() throws {
        let data = Data(#"{"digest":"d","assets":{"index.html":"a","assets/main.js":"b","licenses/Muya.txt":"c"}}"#.utf8)
        let manifest = try JSONDecoder().decode(EditorAssets.self, from: data)
        XCTAssertEqual(manifest.resource(for: EditorAssets.entry)?.mime, "text/html")
        let script = try XCTUnwrap(URL(string: "muyu://editor/assets/main.js"))
        XCTAssertEqual(manifest.resource(for: script)?.mime, "text/javascript")
        for address in [
            "https://editor/index.html", "muyu://other/index.html", "muyu://editor:80/index.html",
            "muyu://user@editor/index.html", "muyu://editor/index.html?demo", "muyu://editor/index.html#x",
            "muyu://editor/../index.html", "muyu://editor/assets/%2e%2e%2findex.html",
            "muyu://editor/assets/missing.js", "muyu://editor/licenses/Muya.txt",
        ] {
            XCTAssertNil(manifest.resource(for: try XCTUnwrap(URL(string: address))), address)
        }
    }
}
