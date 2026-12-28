package dev.muyu.android

import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class EditorPortTest {
    private val changes = mutableListOf<Boolean>()
    private val port = EditorPort { changes.add(it) }
    private val sent = mutableListOf<JSONObject>()

    private fun receive(fields: String, instance: String = "current", protocol: Int = 1) {
        port.receive("""{"protocol":$protocol,"instanceId":"$instance",$fields}""") {
            sent.add(JSONObject(it))
        }
    }

    private fun ready() = receive(""""type":"ready","commands":["focus","undo","redo"]""")

    @Test
    fun onlyMatchingResponsesCompleteRequests() = runBlocking {
        val markdown = "你好🌿\n</script> \"quoted\""
        val opened = async(start = CoroutineStart.UNDISPATCHED) { port.open(markdown) }
        ready()
        kotlinx.coroutines.yield()
        val request = sent.single()
        assertEquals("current", request.getString("instanceId"))
        assertEquals(1, request.getInt("requestId"))
        assertEquals(markdown, request.getString("markdown"))
        receive(""""type":"result","requestId":1""", instance = "old")
        receive(""""type":"result","requestId":2""")
        receive(""""type":"result","requestId":1""", protocol = 2)
        receive(""""type":"changed","revision":3,"pendingComposition":true""", instance = "old")
        kotlinx.coroutines.yield()
        assertFalse(opened.isCompleted)
        assertTrue(changes.isEmpty())
        receive(""""type":"result","requestId":1""")
        opened.await()
        val snapshot = async(start = CoroutineStart.UNDISPATCHED) { port.snapshot() }
        assertEquals(2, sent.last().getInt("requestId"))
        port.dispose()
        receive(""""type":"result","requestId":2,"revision":3,"markdown":"late","pendingComposition":false""")
        snapshot.join()
        assertTrue(snapshot.isCancelled)
    }

    @Test
    fun compositionAndLaterRevisionsBlockHandoff() = runBlocking {
        ready()
        val composing = async(start = CoroutineStart.UNDISPATCHED) { failure { port.snapshot() } }
        receive(""""type":"changed","revision":0,"pendingComposition":true""")
        receive(""""type":"result","requestId":1,"revision":0,"markdown":"ni","pendingComposition":true""")
        assertEquals("COMPOSITION_PENDING", composing.await())
        receive(""""type":"changed","revision":1,"pendingComposition":false""")
        val saved = async(start = CoroutineStart.UNDISPATCHED) { port.snapshot() }
        receive(""""type":"result","requestId":2,"revision":1,"markdown":"你","pendingComposition":false""")
        assertEquals("你", saved.await().markdown)
        receive(""""type":"changed","revision":2,"pendingComposition":false""")
        assertEquals("STALE_REVISION", failure { port.close(saved.await()) })
        assertEquals(2, sent.size)
    }

    @Test
    fun missingTextAndErrorsAreNeverAcceptedAsEmptyDocuments() = runBlocking {
        ready()
        val incomplete = async(start = CoroutineStart.UNDISPATCHED) { failure { port.snapshot() } }
        receive(""""type":"result","requestId":1,"revision":1,"pendingComposition":false""")
        assertEquals("INVALID_SNAPSHOT", incomplete.await())
        val rejected = async(start = CoroutineStart.UNDISPATCHED) { failure { port.snapshot() } }
        receive(""""type":"error","requestId":2,"code":"EDITOR_ERROR"""")
        assertEquals("EDITOR_ERROR", rejected.await())
    }

    @Test
    fun incompatibleHandshakeNeverSendsDraft() = runBlocking {
        receive(""""type":"ready","commands":[]""", protocol = 2)
        assertEquals("UNSUPPORTED_PROTOCOL", failure { port.open("secret") })
        assertTrue(sent.isEmpty())
    }

    @Test
    fun missingCommandsAndLostChannelRejectRequests() = runBlocking {
        port.receive("""{"protocol":1,"instanceId":"current","type":"ready","commands":["focus"]}""") {
            throw IllegalStateException("The WebView is gone")
        }
        assertEquals("UNSUPPORTED_COMMAND", failure { port.command("redo") })
        assertEquals("CHANNEL_CLOSED", failure { port.command("focus") })
    }

    private suspend fun failure(action: suspend () -> Unit): String {
        try {
            action()
            error("Expected a rejected editor request")
        } catch (e: EditorPort.Failure) {
            return e.code
        }
    }
}
