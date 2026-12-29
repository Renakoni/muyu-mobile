import type { IIndexCursor, Muya } from '@muyajs/core'
import { CommandError } from './commands'
import { rememberScroll } from './viewport'

function offset(text: string, position: IIndexCursor['anchor']) {
  if (!position) return 0
  let start = 0
  for (let i = 0; i < position.line; i++) {
    const newline = text.indexOf('\n', start)
    if (newline < 0) return text.length
    start = newline + 1
  }
  const end = text.indexOf('\n', start)
  return Math.min(start + position.ch, end < 0 ? text.length : end)
}

function position(text: string, at: number) {
  const before = text.slice(0, at)
  return { line: before.split('\n').length - 1, ch: at - before.lastIndexOf('\n') - 1 }
}

// setSelectionRange alone does not scroll a textarea. Measure the prefix
// with the same wrapping rules without moving focus away from native search.
function reveal(node: HTMLTextAreaElement, at: number) {
  if (!at) {
    node.scrollTop = 0
    return
  }
  if (node.scrollHeight <= node.clientHeight) return
  const probe = node.cloneNode(false) as HTMLTextAreaElement
  Object.assign(probe.style, {
    position: 'fixed', visibility: 'hidden', overflow: 'hidden',
    width: node.clientWidth + 'px', height: '0', paddingBottom: '0',
  })
  probe.value = node.value.slice(0, at)
  node.after(probe)
  const bottom = probe.scrollHeight
  probe.remove()
  const line = parseFloat(getComputedStyle(node).lineHeight)
  const margin = Math.min(line, node.clientHeight / 4)
  if (bottom - line < node.scrollTop || bottom > node.scrollTop + node.clientHeight - margin)
    node.scrollTop = bottom - (node.clientHeight + line) / 2
}

export function enterSource(editor: Muya, markdown: string, publish: () => void) {
  const saved = editor.getSelectionState()
  const restoreScroll = rememberScroll(editor.domNode)
  const node = document.createElement('textarea')
  node.setAttribute('aria-label', 'Markdown')
  node.spellcheck = false
  node.autocapitalize = 'off'
  node.setAttribute('autocorrect', 'off')
  node.value = markdown
  // Textareas normalize all line endings. Keep the host copy until an edit.
  const initial = node.value
  const caret = editor.getCursorOffset(initial)
  const anchor = offset(initial, caret?.anchor ?? null)
  const focus = offset(initial, caret?.focus ?? null)
  const style = () => {
    node.lang = editor.domNode.lang
    node.style.fontSize = editor.options.fontSize + 'px'
    node.style.lineHeight = String(editor.options.lineHeight)
  }
  style()
  editor.blur(true)
  editor.domNode.hidden = true
  editor.domNode.after(node)
  node.onfocus = node.onblur = node.onselect = publish
  document.addEventListener('selectionchange', publish)
  node.focus({ preventScroll: true })
  node.setSelectionRange(Math.min(anchor, focus), Math.max(anchor, focus), anchor > focus ? 'backward' : 'forward')
  reveal(node, focus)

  function remove() {
    document.removeEventListener('selectionchange', publish)
    node.onfocus = node.onblur = node.onselect = null
    node.remove()
    editor.domNode.hidden = false
  }

  return {
    node,
    markdown: () => node.value === initial ? markdown : node.value,
    style,
    remove,
    selection: () => [node.selectionStart, node.selectionEnd, node.selectionDirection],
    selectMatch(start: number, end: number) {
      node.setSelectionRange(start, end)
      reveal(node, end)
    },
    toolbar: () => ({
      focused: document.activeElement === node,
      canUndo: document.queryCommandEnabled('undo'),
      canRedo: document.queryCommandEnabled('redo'),
      selection: node.selectionStart === node.selectionEnd ? 'caret' : 'text',
      activeFormats: [], block: 'source', inTable: false,
    }),
    command(name: string, { text }: Record<string, unknown>) {
      if (name === 'blur') return node.blur()
      node.focus({ preventScroll: true })
      if (name === 'focus') return
      if (name === 'selectAll') return node.select()
      if (name === 'undo' || name === 'redo') {
        if (document.queryCommandEnabled(name)) document.execCommand(name)
        return
      }
      if (name !== 'softBreak' && name !== 'insertText') throw new CommandError('UNSUPPORTED_COMMAND')
      const value = name === 'softBreak' ? '\n' : text
      if (typeof value !== 'string') throw new CommandError('INVALID_ARGUMENT')
      // Let the web view keep the same undo chain as keyboard and IME input.
      if (!document.execCommand('insertText', false, value)) throw new CommandError('EDITOR_ERROR')
    },
    leave(read: boolean) {
      const { value, selectionStart, selectionEnd, selectionDirection } = node
      const changed = value !== initial
      // Parse and commit before detaching. On failure the text remains editable.
      if (changed) editor.replaceContent(value, saved)
      editor.setReadOnly(read)
      remove()
      if (!changed) {
        if (!read && saved) editor.setSelection(saved)
        restoreScroll()
      } else if (!read) {
        const start = position(value, selectionStart)
        const end = position(value, selectionEnd)
        const cursor = selectionDirection === 'backward' ? { anchor: end, focus: start } : { anchor: start, focus: end }
        if (!editor.setCursorByOffset(cursor, value)) editor.focus()
      }
    },
  }
}
