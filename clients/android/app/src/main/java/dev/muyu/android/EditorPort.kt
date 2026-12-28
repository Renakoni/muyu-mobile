package dev.muyu.android

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONException
import org.json.JSONObject

private const val RESPONSE_TIMEOUT_MS = 10_000L

/** One main-frame channel for one mount. All calls run on the UI thread. */
internal class EditorPort(private val changed: (Boolean) -> Unit) {
    class Failure(val code: String) : Exception(code)
    data class Snapshot(val revision: Int, val markdown: String)

    private val ready = CompletableDeferred<Unit>()
    private val pending = mutableMapOf<Int, CompletableDeferred<JSONObject>>()
    private var send: ((String) -> Unit)? = null
    private var instance: String? = null
    private var nextId = 0
    private var revision = 0
    private var disposed = false
    var commands = emptySet<String>()
        private set
    var composing = false
        private set

    fun receive(raw: String, reply: (String) -> Unit) {
        if (disposed) return
        val message = try {
            JSONObject(raw)
        } catch (_: JSONException) {
            return
        }
        val id = message.opt("instanceId") as? String ?: return
        if (id.isEmpty()) return
        if (!ready.isCompleted && message.opt("type") == "ready") {
            if (message.opt("protocol") != 1) {
                ready.completeExceptionally(Failure("UNSUPPORTED_PROTOCOL"))
                return
            }
            val capabilities = message.optJSONArray("commands")
            if (capabilities != null) {
                commands = (0 until capabilities.length()).mapNotNull { capabilities.opt(it) as? String }.toSet()
            }
            instance = id
            send = reply
            ready.complete(Unit)
            return
        }
        if (instance != id || message.opt("protocol") != 1) return
        when (message.opt("type")) {
            "changed" -> {
                val number = message.opt("revision") as? Int ?: return
                if (number < revision) return
                composing = message.opt("pendingComposition") as? Boolean ?: return
                revision = number
                changed(composing)
            }
            "result", "error" -> {
                val requestId = message.opt("requestId") as? Int ?: return
                pending.remove(requestId)?.complete(message)
            }
        }
    }

    suspend fun open(markdown: String) {
        withTimeoutOrNull(RESPONSE_TIMEOUT_MS) { ready.await() } ?: throw Failure("TIMEOUT")
        request("open", "markdown", markdown)
    }

    suspend fun command(name: String) {
        if (name !in commands) throw Failure("UNSUPPORTED_COMMAND")
        request("command", "command", name)
    }

    suspend fun snapshot(): Snapshot {
        if (composing) throw Failure("COMPOSITION_PENDING")
        val result = request("snapshot")
        val number = result.opt("revision") as? Int ?: throw Failure("INVALID_SNAPSHOT")
        val text = result.opt("markdown") as? String ?: throw Failure("INVALID_SNAPSHOT")
        if (composing || result.opt("pendingComposition") != false) throw Failure("COMPOSITION_PENDING")
        if (number < revision) throw Failure("STALE_REVISION")
        revision = number
        return Snapshot(number, text)
    }

    suspend fun close(snapshot: Snapshot) {
        if (composing) throw Failure("COMPOSITION_PENDING")
        if (snapshot.revision != revision) throw Failure("STALE_REVISION")
        request("close", "revision", snapshot.revision)
        dispose()
    }

    fun dispose() {
        disposed = true
        send = null
        ready.cancel()
        val outstanding = pending.values.toList()
        pending.clear()
        outstanding.forEach { it.cancel() }
    }

    private suspend fun request(type: String, key: String? = null, value: Any? = null): JSONObject {
        val post = send ?: throw Failure("NOT_OPEN")
        val id = ++nextId
        val message = JSONObject().put("protocol", 1).put("instanceId", instance)
            .put("requestId", id).put("type", type)
        if (key != null) message.put(key, value)
        val response = CompletableDeferred<JSONObject>()
        pending[id] = response
        try {
            try {
                post(message.toString())
            } catch (_: IllegalStateException) {
                throw Failure("CHANNEL_CLOSED")
            }
            // A timed-out close may already have unmounted the page. Other requests
            // can fail without discarding the live editor.
            val result = withTimeoutOrNull(RESPONSE_TIMEOUT_MS) { response.await() }
                ?: throw Failure(if (type == "close") "CLOSE_TIMEOUT" else "TIMEOUT")
            if (result.opt("type") == "error") throw Failure(result.optString("code"))
            return result
        } finally {
            pending.remove(id)
        }
    }
}
