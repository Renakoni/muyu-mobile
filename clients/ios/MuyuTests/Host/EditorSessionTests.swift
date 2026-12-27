import XCTest
@testable import Muyu

final class EditorSessionTests: XCTestCase {
    private func opened() throws -> EditorSession {
        var session = EditorSession(markdown: "春天🌱")
        _ = session.receive(#"{"protocol":1,"instanceId":"a","type":"ready","commands":["focus","undo"]}"#)
        let request = try XCTUnwrap(session.pending)
        let data = try JSONEncoder().encode(request)
        let object = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? NSDictionary)
        XCTAssertEqual(object, ["protocol": 1, "instanceId": "a", "type": "open",
                                "requestId": 1, "markdown": "春天🌱"] as NSDictionary)
        _ = session.receive(#"{"protocol":1,"instanceId":"a","type":"result","requestId":1}"#)
        return session
    }

    func testVersionAndCapabilitiesGateCommands() throws {
        var incompatible = EditorSession(markdown: "原稿")
        let event = incompatible.receive(#"{"protocol":2,"instanceId":"a","type":"ready"}"#)
        guard case .failed("UNSUPPORTED_PROTOCOL") = event else { return XCTFail("Unexpected open") }

        var session = try opened()
        XCTAssertNil(session.command("redo"))
        _ = session.command("undo")
        XCTAssertEqual(session.pending?.command, "undo")
        XCTAssertEqual(session.pending?.requestId, 2)
        XCTAssertNil(session.snapshot(.reopen))
    }

    func testCompositionBlocksCommandsAndAConcurrentHandoff() throws {
        var session = try opened()
        _ = session.snapshot(.reopen)
        _ = session.receive(#"{"protocol":1,"instanceId":"a","type":"changed","revision":0,"pendingComposition":true}"#)
        _ = session.receive(#"{"protocol":1,"instanceId":"a","type":"result","requestId":2,"revision":0,"pendingComposition":false,"markdown":"old"}"#)
        XCTAssertNil(session.pending)
        XCTAssertNil(session.command("undo"))
        XCTAssertNil(session.snapshot(.reopen))
        XCTAssertEqual(session.markdown, "春天🌱")

        _ = session.receive(#"{"protocol":1,"instanceId":"a","type":"changed","revision":1,"pendingComposition":false}"#)
        _ = session.snapshot(.reopen)
        _ = session.receive(#"{"protocol":1,"instanceId":"a","type":"result","requestId":3,"revision":1,"pendingComposition":false,"markdown":"春天🌱你好\n"}"#)
        let close = try XCTUnwrap(session.pending)
        XCTAssertEqual(close.type, .close)
        XCTAssertEqual(close.revision, 1)
        XCTAssertTrue(session.isOpen)
        let done = session.receive(#"{"protocol":1,"instanceId":"a","type":"result","requestId":4}"#)
        guard case .closed = done else { return XCTFail("Close was not acknowledged") }
        XCTAssertEqual(session.markdown, "春天🌱你好\n")
        XCTAssertFalse(session.isOpen)
    }

    func testPendingSnapshotAndFailedSamplingNeverBecomeRecoveryText() throws {
        var session = try opened()
        _ = session.snapshot(.reopen)
        _ = session.receive(#"{"protocol":1,"instanceId":"a","type":"result","requestId":2,"revision":0,"pendingComposition":true,"markdown":"ni"}"#)
        XCTAssertTrue(session.isComposing)
        _ = session.receive(#"{"protocol":1,"instanceId":"a","type":"changed","revision":0,"pendingComposition":false}"#)
        _ = session.snapshot(.preview)
        _ = session.receive(#"{"protocol":1,"instanceId":"a","type":"error","requestId":3,"code":"EDITOR_ERROR"}"#)
        _ = session.snapshot(.reopen)
        _ = session.receive(#"{"protocol":1,"instanceId":"a","type":"result","requestId":4,"revision":0,"pendingComposition":false}"#)
        XCTAssertTrue(session.canRequest)
        XCTAssertEqual(session.markdown, "春天🌱")
    }

    func testOldResponsesAndNewerEditsCannotAuthorizeClose() throws {
        var session = try opened()
        _ = session.snapshot(.reopen)
        _ = session.receive(#"{"protocol":1,"instanceId":"previous","type":"result","requestId":2,"revision":7,"pendingComposition":false,"markdown":"wrong"}"#)
        _ = session.receive(#"{"protocol":1,"instanceId":"a","type":"result","requestId":1,"revision":7,"pendingComposition":false,"markdown":"wrong"}"#)
        XCTAssertEqual(session.pending?.type, .snapshot)
        _ = session.receive(#"{"protocol":1,"instanceId":"a","type":"changed","revision":2,"pendingComposition":false}"#)
        _ = session.receive(#"{"protocol":1,"instanceId":"a","type":"result","requestId":2,"revision":1,"pendingComposition":false,"markdown":"stale"}"#)
        XCTAssertEqual(session.markdown, "春天🌱")
        XCTAssertTrue(session.canRequest)

        _ = session.snapshot(.reopen)
        _ = session.receive(#"{"protocol":1,"instanceId":"a","type":"result","requestId":3,"revision":2,"pendingComposition":false,"markdown":"秋天\n"}"#)
        _ = session.receive(#"{"protocol":1,"instanceId":"a","type":"error","requestId":4,"code":"STALE_REVISION"}"#)
        _ = session.receive(#"{"protocol":1,"instanceId":"a","type":"result","requestId":4}"#)
        XCTAssertTrue(session.canRequest)
        XCTAssertEqual(session.markdown, "秋天\n")
    }

    func testTimedOutReopenCannotCloseThePageAfterAnotherRequest() throws {
        var session = try opened()
        _ = session.snapshot(.reopen)
        guard case .rejected("TIMEOUT") = session.timedOut() else { return XCTFail("Lost the live page") }
        _ = session.snapshot(.automatic)
        _ = session.receive(#"{"protocol":1,"instanceId":"a","type":"result","requestId":2,"revision":1,"pendingComposition":false,"markdown":"late"}"#)
        XCTAssertEqual(session.pending?.requestId, 3)
        XCTAssertEqual(session.markdown, "春天🌱")
        _ = session.receive(#"{"protocol":1,"instanceId":"a","type":"result","requestId":3,"revision":2,"pendingComposition":false,"markdown":"新稿"}"#)
        XCTAssertTrue(session.canRequest)
        XCTAssertEqual(session.markdown, "新稿")
    }

    func testMissingReadyOrCloseAcknowledgementRequiresRecovery() throws {
        var loading = EditorSession(markdown: "原稿")
        guard case .failed("TIMEOUT") = loading.timedOut() else { return XCTFail("Still waiting for ready") }

        var session = try opened()
        _ = session.snapshot(.reopen)
        _ = session.receive(#"{"protocol":1,"instanceId":"a","type":"result","requestId":2,"revision":1,"pendingComposition":false,"markdown":"新稿"}"#)
        XCTAssertEqual(session.pending?.type, .close)
        guard case .failed("TIMEOUT") = session.timedOut() else { return XCTFail("Unconfirmed close") }
        XCTAssertNil(session.receive(#"{"protocol":1,"instanceId":"a","type":"result","requestId":3}"#))
        XCTAssertEqual(session.markdown, "新稿")
    }
}
