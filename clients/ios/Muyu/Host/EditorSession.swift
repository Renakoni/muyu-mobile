import Foundation

/// One instance per web view. Only a settled snapshot may replace the recovery copy.
struct EditorSession {
    enum Capture { case automatic, preview, reopen }

    struct Request: Encodable {
        enum Kind: String, Encodable { case open, command, snapshot, close }

        let `protocol` = 1
        let instanceId: String
        let requestId: Int
        let type: Kind
        var markdown: String?
        var command: String?
        var revision: Int?
    }

    private struct Message: Decodable {
        let `protocol`: Int
        let instanceId: String
        let type: String
        let commands: [String]?
        let requestId: Int?
        let revision: Int?
        let pendingComposition: Bool?
        let markdown: String?
        let code: String?
    }

    enum Event {
        case send(Request)
        case opened, changed, completed, captured, preview, closed
        case rejected(String)
        case failed(String)
    }

    private(set) var markdown: String
    private(set) var commands: Set<String> = []
    private(set) var isOpen = false
    private(set) var isComposing = false
    private(set) var revision = 0
    private(set) var pending: Request?
    private var instanceId = ""
    private var sequence = 0
    private var capture: Capture = .automatic

    init(markdown: String) {
        self.markdown = markdown
    }

    var canRequest: Bool { isOpen && !isComposing && pending == nil }

    mutating func command(_ name: String) -> Event? {
        guard canRequest, commands.contains(name) else { return nil }
        return send(.command, command: name)
    }

    mutating func snapshot(_ purpose: Capture) -> Event? {
        guard canRequest else { return nil }
        capture = purpose
        return send(.snapshot)
    }

    mutating func timedOut() -> Event {
        let kind = pending?.type
        pending = nil
        // Only open and close can leave the page's lifetime uncertain.
        return kind == .snapshot || kind == .command ? .rejected("TIMEOUT") : .failed("TIMEOUT")
    }

    private mutating func send(_ type: Request.Kind, command: String? = nil) -> Event {
        sequence += 1
        let request = Request(instanceId: instanceId, requestId: sequence, type: type,
                              markdown: type == .open ? markdown : nil, command: command,
                              revision: type == .close ? revision : nil)
        pending = request
        return .send(request)
    }

    mutating func receive(_ raw: String) -> Event? {
        guard let message = try? JSONDecoder().decode(Message.self, from: Data(raw.utf8)) else { return nil }
        if message.type == "ready" {
            guard instanceId.isEmpty, !message.instanceId.isEmpty else { return nil }
            guard message.protocol == 1 else { return .failed("UNSUPPORTED_PROTOCOL") }
            instanceId = message.instanceId
            commands = Set(message.commands ?? [])
            return send(.open)
        }
        guard message.instanceId == instanceId, message.protocol == 1 else { return nil }

        if message.type == "changed" {
            guard isOpen, let value = message.revision, value >= revision,
                  let composing = message.pendingComposition else { return nil }
            revision = value
            isComposing = composing
            return .changed
        }

        guard let request = pending, message.requestId == request.requestId,
              message.type == "result" || message.type == "error" else { return nil }
        pending = nil
        if message.type == "error" {
            let code = message.code ?? "EDITOR_ERROR"
            return request.type == .open ? .failed(code) : .rejected(code)
        }
        switch request.type {
        case .open:
            isOpen = true
            return .opened
        case .command:
            return .completed
        case .snapshot:
            guard let value = message.revision, value >= revision else { return .rejected("STALE_REVISION") }
            guard let composing = message.pendingComposition, let text = message.markdown else {
                return .rejected("INVALID_SNAPSHOT")
            }
            if composing { isComposing = true }
            guard !isComposing else { return .rejected("COMPOSITION_PENDING") }
            revision = value
            markdown = text
            switch capture {
            case .automatic: return .captured
            case .preview: return .preview
            case .reopen: return send(.close)
            }
        case .close:
            isOpen = false
            return .closed
        }
    }
}
