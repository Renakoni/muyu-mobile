package dev.muyu.android

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.KeyEvent
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.webkit.WebView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.children
import androidx.core.view.isVisible
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.filters.SdkSuppress
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.runner.lifecycle.ActivityLifecycleCallback
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import dev.muyu.android.databinding.ActivityMainBinding
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit

@RunWith(AndroidJUnit4::class)
class EditorActivityTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val draft = File(context.noBackupFilesDir, "draft.md")
    private val previous = draft.takeIf { it.exists() }?.readBytes()
    private lateinit var scenario: ActivityScenario<MainActivity>

    private fun launchEditor(text: String = "河岸🌿\n", systemKeyboard: Boolean = false): InputConnection {
        draft.writeText(text)
        // Keep the system IME from committing the test IME's preedit. The flag
        // must be set before the window attaches, not after input has started.
        val monitor = ActivityLifecycleMonitorRegistry.getInstance()
        val isolateIme = ActivityLifecycleCallback { activity, stage ->
            if (activity is MainActivity && stage == Stage.CREATED)
                activity.window.addFlags(WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM)
        }
        if (!systemKeyboard) monitor.addLifecycleCallback(isolateIme)
        try {
            scenario = ActivityScenario.launch(MainActivity::class.java)
        } finally {
            if (!systemKeyboard) monitor.removeLifecycleCallback(isolateIme)
        }
        if (!systemKeyboard) {
            // A keyboard in the window behind us can still be visible. Enter via a
            // real Tab event so Android's focus navigation runs on unhandled keys.
            await("window ready for Tab") { preview.isEnabled && webView().hasWindowFocus() }
            InstrumentationRegistry.getInstrumentation().sendKeyDownUpSync(KeyEvent.KEYCODE_TAB)
        }
        var requested: WebView? = null
        var connection: InputConnection? = null
        await(if (systemKeyboard) "soft keyboard after one tap" else "WebView input connection") {
            check(!warning.isVisible) { warning.text }
            val view = root.children.filterIsInstance<WebView>().singleOrNull() ?: return@await false
            if (!preview.isEnabled || !view.hasWindowFocus()) return@await false
            // A system configuration change can replace the Activity during launch.
            if (systemKeyboard && view !== requested) {
                keyboard.performClick()
                requested = view
            }
            if (!view.hasFocus() || !view.onCheckIsTextEditor() || (systemKeyboard && !keyboardVisible())) return@await false
            connection = view.onCreateInputConnection(EditorInfo())
            connection != null
        }
        return checkNotNull(connection)
    }

    @After
    fun restore() {
        if (::scenario.isInitialized) scenario.close()
        if (previous == null) draft.delete() else draft.writeBytes(previous)
    }

    @Test
    fun keyboardButtonOpensOnFirstTapAndKeepsSelectionOnReopen() {
        val connection = launchEditor(systemKeyboard = true)
        connection.onIme { setSelection(1, 2) }
        connection.onIme { getSelectedText(0).toString() == "岸" }
        onUi { keyboard.performClick() }
        await("keyboard hidden") { !keyboardVisible() }
        onUi { keyboard.performClick() }
        await("keyboard reopened") { keyboardVisible() }
        connection.onIme { commitText("畔", 1) }
        awaitDraft("河畔🌿\n")
    }

    @Test
    fun tabFocusStartsInsideTheHeadingWithoutBreakingItsMarker() {
        val connection = launchEditor("# 河岸🌿\n")
        connection.onIme { commitText("雨", 1) }
        awaitDraft("# 雨河岸🌿\n")
    }

    @Test
    fun committedTextSurvivesUndoRedoAndRemount() {
        val connection = launchEditor()
        connection.onIme { setComposingText("ni", 1) }
        await("inline composition") { status.text == context.getString(R.string.composing) }
        onUi {
            assertFalse(preview.isEnabled)
            assertFalse(undo.isEnabled)
        }
        assertEquals("河岸🌿\n", draft.readText())
        connection.onIme { setComposingText("nihao", 1) }
        connection.onIme { commitText("你好", 1) }
        val edited = "你好河岸🌿\n"
        awaitDraft(edited)
        onUi { undo.performClick() }
        awaitDraft("河岸🌿\n")
        onUi { redo.performClick() }
        awaitDraft(edited)
        onUi { preview.performClick() }
        await("native copy") { reader.isVisible && markdown.text.toString() == edited }
        onUi {
            assertTrue(root.children.none { it is WebView })
            reopen.performClick()
        }
        await("new editor") { preview.isVisible && preview.isEnabled }
        onUi { preview.performClick() }
        await("same copy after remount") { reader.isVisible && !warning.isVisible }
        onUi { assertEquals(edited, markdown.text.toString()) }
    }

    @Test
    fun composingAcrossParagraphsReplacesSelectionOnce() {
        val original = "甲乙丙\n\n丁戊己\n"
        val connection = launchEditor(original)
        connection.onIme {
            val text = getTextAfterCursor(64, 0).toString()
            val end = text.indexOf('丁')
            check(end > 1) { "Unexpected surrounding text: $text" }
            setSelection(1, end + 1)
        }
        connection.onIme { setComposingText("hao", 1) }
        await("composition over selection") { !preview.isEnabled }
        assertEquals(original, draft.readText())
        connection.onIme { commitText("好", 1) }
        awaitDraft("甲好戊己\n")
        onUi { undo.performClick() }
        awaitDraft(original)
        onUi { redo.performClick() }
        awaitDraft("甲好戊己\n")
    }

    @Test
    fun interruptedWriteRecoversThePreviousDraftInsteadOfTheSample() {
        // Older AtomicFile implementations moved the committed file to .bak
        // before creating the replacement. Model a process death in that gap.
        val saved = "上一次保存的正文🌿\n"
        val backup = File(draft.path + ".bak")
        check(backup.createNewFile())
        try {
            backup.writeText(saved)
            if (draft.exists()) check(draft.delete())
            scenario = ActivityScenario.launch(MainActivity::class.java)
            await("editor after interrupted write") { preview.isEnabled }
            onUi { preview.performClick() }
            await("recovered draft") { reader.isVisible && !warning.isVisible }
            onUi { assertEquals(saved, markdown.text.toString()) }
        } finally {
            backup.delete()
        }
    }

    @Test
    fun backgroundedEditorRestoresCommittedTextAfterRecreation() {
        val connection = launchEditor()
        connection.onIme { setComposingText("yu", 1) }
        await("composition started") { !preview.isEnabled }
        connection.onIme { commitText("雨", 1) }
        await("composition finished") { preview.isEnabled }
        scenario.moveToState(Lifecycle.State.CREATED)
        awaitDraft("雨河岸🌿\n")
        scenario.recreate()
        scenario.moveToState(Lifecycle.State.RESUMED)
        await("editor after resume") { preview.isEnabled }
        onUi { preview.performClick() }
        await("resumed copy") { reader.isVisible && !warning.isVisible }
        onUi { assertEquals("雨河岸🌿\n", markdown.text.toString()) }
    }

    @Test
    @SdkSuppress(minSdkVersion = 29)
    fun rendererExitKeepsCommittedCopyAndAllowsRetry() {
        val connection = launchEditor()
        connection.onIme { commitText("雨后", 1) }
        val edited = "雨后河岸🌿\n"
        awaitDraft(edited)
        connection.onIme { setComposingText("shan", 1) }
        await("composition before renderer exit") { status.text == context.getString(R.string.composing) }
        onUi { assertTrue(webView().webViewRenderProcess!!.terminate()) }
        await("recovery after renderer exit") { warning.isVisible && reader.isVisible }
        onUi {
            assertEquals(edited, markdown.text.toString())
            reopen.performClick()
        }
        await("recovered editor") { preview.isVisible && preview.isEnabled }
        onUi { preview.performClick() }
        await("recovered markdown") { reader.isVisible && !warning.isVisible }
        onUi { assertEquals(edited, markdown.text.toString()) }
    }

    private fun InputConnection.onIme(action: InputConnection.() -> Boolean) {
        val task = FutureTask { action() }
        (handler ?: Handler(Looper.getMainLooper())).post(task)
        assertTrue(task.get(5, TimeUnit.SECONDS))
    }

    private fun ActivityMainBinding.webView() = root.children.filterIsInstance<WebView>().single()

    private fun ActivityMainBinding.keyboardVisible() =
        ViewCompat.getRootWindowInsets(root)?.isVisible(WindowInsetsCompat.Type.ime()) == true

    private fun onUi(action: ActivityMainBinding.() -> Unit) {
        scenario.onActivity { ActivityMainBinding.bind(it.findViewById(R.id.root)).action() }
    }

    private fun awaitDraft(text: String) = await("snapshot with $text") {
        draft.exists() && draft.readText() == text
    }

    private fun await(label: String, ready: ActivityMainBinding.() -> Boolean) {
        val until = SystemClock.elapsedRealtime() + 15_000
        do {
            var done = false
            onUi { done = ready() }
            if (done) return
            SystemClock.sleep(50)
        } while (SystemClock.elapsedRealtime() < until)
        onUi { error("Timed out waiting for $label. Status: ${status.text}, draft: ${draft.readText()}") }
    }
}
