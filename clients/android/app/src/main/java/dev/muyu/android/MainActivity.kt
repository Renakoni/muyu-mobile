package dev.muyu.android

import android.os.Bundle
import android.util.AtomicFile
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.widget.LinearLayout
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.addCallback
import androidx.core.util.readText
import androidx.core.util.writeText
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsCompat.Type
import androidx.core.view.isVisible
import androidx.lifecycle.lifecycleScope
import dev.muyu.android.databinding.ActivityMainBinding
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException

// An Activity can be recreated while a previous write is finishing.
private val draftIO = Dispatchers.IO.limitedParallelism(1)

class MainActivity : ComponentActivity() {
    private enum class Mode { LOADING, EDITING, CLOSING, PREVIEW, FAILED }

    private lateinit var ui: ActivityMainBinding
    private val draft by lazy { AtomicFile(File(noBackupFilesDir, "draft.md")) }
    private var markdown: String? = null
    private var page: EditorPage? = null
    private var mode = Mode.LOADING
    private var autosave: Job? = null
    private var imeVisible = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        ui = ActivityMainBinding.inflate(layoutInflater)
        setContentView(ui.root)
        WindowCompat.getInsetsController(window, ui.root).isAppearanceLightNavigationBars = true
        ViewCompat.setOnApplyWindowInsetsListener(ui.root) { root, insets ->
            val safe = insets.getInsets(Type.systemBars() or Type.displayCutout() or Type.ime())
            root.setPadding(safe.left, safe.top, safe.right, safe.bottom)
            imeVisible = insets.isVisible(Type.ime())
            ui.logo.isVisible = resources.configuration.screenWidthDp >= 360
            ui.toolbar.isVisible = !imeVisible || resources.configuration.screenHeightDp >= 480
            ui.keyboard.contentDescription = getString(if (imeVisible) R.string.hide_keyboard else R.string.keyboard)
            updateTools()
            WindowInsetsCompat.CONSUMED
        }
        ui.undo.setOnClickListener { command("undo") }
        ui.redo.setOnClickListener { command("redo") }
        ui.keyboard.setOnClickListener { if (imeVisible) hideKeyboard() else showKeyboard() }
        ui.preview.setOnClickListener { close(preview = true) }
        ui.reopen.setOnClickListener { open() }
        onBackPressedDispatcher.addCallback(this) {
            when {
                imeVisible -> hideKeyboard()
                mode == Mode.PREVIEW -> open()
                mode == Mode.EDITING -> close(preview = false)
                mode != Mode.CLOSING -> finish()
            }
        }
        open(preview = savedInstanceState?.getBoolean("preview") == true)
    }

    private fun open(preview: Boolean = false) {
        mode = Mode.LOADING
        ui.title.setText(R.string.editor)
        ui.status.setText(R.string.loading)
        ui.reopen.isVisible = false
        ui.reader.isVisible = false
        ui.warning.isVisible = false
        updateTools()
        lifecycleScope.launch {
            val text = markdown ?: try {
                withContext(draftIO) {
                    // openRead can recover a previous commit even when the base file is absent.
                    try {
                        draft.readText()
                    } catch (missing: FileNotFoundException) {
                        if (draft.baseFile.exists()) throw missing
                        assets.open("roundtrip.md").bufferedReader().use { it.readText() }
                    }
                }
            } catch (_: IOException) {
                showCopy(R.string.read_error)
                return@launch
            }
            markdown = text
            if (preview) showCopy() else loadEditor(text)
        }
    }

    private fun loadEditor(text: String) {
        try {
            val editor = EditorPage(this, ::changed, ::command) { source, warning ->
                if (source === page) showCopy(warning)
            }
            page = editor
            ui.root.addView(editor.view, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
            // Establish window focus before the first HTML selection is requested.
            editor.view.requestFocus()
            editor.load()
        } catch (_: RuntimeException) {
            // A missing or disabled WebView provider can also fail during construction.
            showCopy(R.string.unavailable)
            return
        }
        runRequest { editor ->
            editor.port.open(text)
            mode = Mode.EDITING
            ui.status.setText(R.string.editing)
            updateTools()
        }
    }

    private fun changed(composing: Boolean) {
        if (mode != Mode.EDITING) return
        ui.status.setText(if (composing) R.string.composing else R.string.editing)
        updateTools()
        if (composing) autosave?.cancel() else scheduleSnapshot(250)
    }

    private fun scheduleSnapshot(wait: Long) {
        autosave?.cancel()
        autosave = runRequest { editor ->
            delay(wait)
            remember(editor.port.snapshot())
            ui.status.setText(R.string.updated)
        }
    }

    private suspend fun remember(snapshot: EditorPort.Snapshot) {
        markdown = snapshot.markdown
        withContext(draftIO) { draft.writeText(snapshot.markdown) }
    }

    private fun close(preview: Boolean) {
        val port = page?.port ?: return
        if (port.composing) {
            Toast.makeText(this, R.string.finish_composing, Toast.LENGTH_SHORT).show()
            return
        }
        mode = Mode.CLOSING
        autosave?.cancel()
        ui.status.setText(R.string.closing)
        updateTools()
        runRequest { editor ->
            val snapshot = editor.port.snapshot()
            remember(snapshot)
            editor.port.close(snapshot)
            if (preview) showCopy() else finish()
        }
    }

    private fun command(name: String): Boolean {
        if (mode != Mode.EDITING || name !in page?.port?.commands.orEmpty()) return false
        runRequest { it.port.command(name) }
        return true
    }

    private fun showKeyboard() {
        runRequest { editor ->
            val view = editor.view
            view.requestFocus()
            // Preserve the selection when the HTML editor already has focus.
            if (!view.onCheckIsTextEditor()) editor.port.command("focus")
            // Programmatic HTML focus alone does not open the IME on every WebView.
            view.post {
                if (page === editor && !imeVisible) WindowCompat.getInsetsController(window, view).show(Type.ime())
            }
        }
    }

    private fun runRequest(action: suspend (EditorPage) -> Unit): Job = lifecycleScope.launch {
        val current = page ?: return@launch
        val started = mode
        val failure = try {
            action(current)
            return@launch
        } catch (_: IOException) {
            "WRITE_ERROR"
        } catch (error: EditorPort.Failure) {
            error.code
        }
        if (page !== current || mode != started) return@launch
        if (mode == Mode.LOADING || failure == "CHANNEL_CLOSED" || failure == "CLOSE_TIMEOUT") {
            showCopy(if (failure == "TIMEOUT" || failure == "CLOSE_TIMEOUT") R.string.timeout else R.string.load_error)
            return@launch
        }
        mode = Mode.EDITING
        updateTools()
        ui.status.setText(when (failure) {
            "COMPOSITION_PENDING" -> R.string.finish_composing
            "STALE_REVISION" -> R.string.stale
            "WRITE_ERROR" -> R.string.write_error
            else -> R.string.failed
        })
        if (failure == "STALE_REVISION" && !current.port.composing) scheduleSnapshot(0)
    }

    private fun updateTools() {
        val port = page?.port
        val canEdit = mode == Mode.EDITING && port != null && !port.composing
        val commands = port?.commands.orEmpty()
        listOf(ui.undo, ui.redo, ui.keyboard, ui.preview).forEach { it.isVisible = !ui.reader.isVisible }
        ui.undo.isEnabled = canEdit && "undo" in commands
        ui.redo.isEnabled = canEdit && "redo" in commands
        ui.keyboard.isEnabled = imeVisible || (mode == Mode.EDITING && "focus" in commands)
        ui.preview.isEnabled = canEdit
    }

    private fun hideKeyboard() {
        WindowCompat.getInsetsController(window, ui.root).hide(Type.ime())
    }

    private fun showCopy(warning: Int? = null) {
        hideKeyboard()
        releasePage()
        mode = if (warning == null) Mode.PREVIEW else Mode.FAILED
        ui.title.setText(R.string.source)
        ui.status.setText(R.string.local_copy)
        ui.markdown.text = markdown
        ui.reader.scrollTo(0, 0)
        ui.reader.isVisible = true
        ui.reopen.setText(if (warning == null) R.string.reopen else R.string.retry)
        ui.reopen.isVisible = true
        ui.warning.isVisible = warning != null
        if (warning != null) ui.warning.setText(warning)
        updateTools()
    }

    private fun releasePage() {
        autosave?.cancel()
        val old = page ?: return
        page = null
        ui.root.removeView(old.view)
        old.destroy()
    }

    override fun onPause() {
        if (mode == Mode.EDITING && page?.port?.composing == false) scheduleSnapshot(0)
        super.onPause()
    }

    override fun onStop() {
        page?.view?.onPause()
        super.onStop()
    }

    override fun onStart() {
        super.onStart()
        page?.view?.onResume()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        outState.putBoolean("preview", mode == Mode.PREVIEW)
        super.onSaveInstanceState(outState)
    }

    override fun onDestroy() {
        releasePage()
        super.onDestroy()
    }
}
