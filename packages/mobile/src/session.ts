import { Muya, SelectionType } from '@muyajs/core'

export const commands = [
  'focus', 'blur', 'undo', 'redo', 'state', 'selectAll', 'insertText', 'softBreak',
  'format', 'paragraph', 'table', 'style',
]

const formats = ['strong', 'em', 'del', 'inline_code', 'inline_math', 'mark', 'clear']
const blocks = [
  'paragraph', 'heading 1', 'heading 2', 'heading 3', 'heading 4', 'heading 5', 'heading 6',
  'ul-bullet', 'ol-order', 'ul-task', 'blockquote', 'pre', 'mathblock', 'hr',
  'upgrade heading', 'degrade heading', 'loose-list-item', 'reset-to-paragraph',
]

export class CommandError extends Error {}

function setStyle(root: HTMLElement, editor: Muya, args: Record<string, unknown>) {
  const { fontSize, lineHeight, dark, foreground, background, accent } = args
  if ((fontSize !== undefined && (typeof fontSize !== 'number' || !Number.isFinite(fontSize) || fontSize <= 0))
    || (lineHeight !== undefined && (typeof lineHeight !== 'number' || !Number.isFinite(lineHeight) || lineHeight < 1))
    || (dark !== undefined && typeof dark !== 'boolean')
    || [foreground, background, accent].some(color => color !== undefined
      && (typeof color !== 'string' || !/^#[\da-f]{6}$/i.test(color)))) throw new CommandError('INVALID_ARGUMENT')
  if (dark !== undefined) root.toggleAttribute('data-dark', dark)
  if (typeof foreground === 'string') root.style.setProperty('--ink', foreground)
  if (typeof background === 'string') root.style.setProperty('--paper', background)
  if (typeof accent === 'string') root.style.setProperty('--accent', accent)
  editor.setOptions({ fontSize: fontSize ?? editor.options.fontSize, lineHeight: lineHeight ?? editor.options.lineHeight })
}

function selectionInfo(editor: Muya) {
  const selected = editor.getSelection()
  const text = selected?.kind === SelectionType.TEXT ? selected.context : null
  const ancestors = selected?.context.affiliation ?? []
  const container = ancestors.find(a => a.listType || /^(blockquote|pre|h[1-6])$/.test(a.type))
  const inTable = selected?.kind === SelectionType.TABLE || ancestors.some(a => a.blockName === 'table')
  let block = inTable ? 'table' : 'paragraph'
  if (container?.listType) block = container.listType === 'order' ? 'ol-order' : 'ul-' + container.listType
  else if (container) block = container.type.replace(/^h([1-6])$/, 'heading $1')
  return {
    selection: text?.isCollapsed ? 'caret' : selected?.kind ?? 'none',
    activeFormats: text?.formats.map(f => f.type).filter(type => formats.includes(type)) ?? [],
    inTable,
    block,
  }
}

function edit(editor: Muya, name: string, args: Record<string, unknown>) {
  const { text, format, block, action, rows, columns } = args
  switch (name) {
    case 'undo':
    case 'redo':
    case 'selectAll':
      return editor[name]()
    case 'softBreak':
      if (!editor.insertLineBreak()) throw new CommandError('NO_SELECTION')
      return
    case 'insertText':
      if (typeof text !== 'string') break
      if (!editor.insertText(text)) throw new CommandError('NO_SELECTION')
      return
    case 'format':
      if (typeof format !== 'string' || !formats.includes(format)) break
      return editor.transact(() => editor.format(format))
    case 'paragraph':
      if (typeof block !== 'string' || !blocks.includes(block)) break
      return editor.updateParagraph(block)
    case 'table':
      if (action === 'create') {
        if (typeof rows !== 'number' || typeof columns !== 'number'
          || !Number.isSafeInteger(rows) || !Number.isSafeInteger(columns) || rows < 2 || columns < 1) break
        return editor.transact(() => editor.createTable({ rows, columns }))
      }
      if (typeof action === 'string' && editor.updateTable(action)) return
      break
    default:
      throw new CommandError('UNSUPPORTED_COMMAND')
  }
  throw new CommandError('INVALID_ARGUMENT')
}

export interface EditorState {
  revision: number
  pendingComposition: boolean
}

export interface Snapshot extends EditorState {
  markdown: string
}

export function openEditor(root: HTMLElement, markdown: string, changed: (state: EditorState) => void,
  emit?: (type: string, fields: object) => void) {
  // Muya replaces its target. Keep the host's mount point stable across sessions.
  const target = document.createElement('div')
  root.replaceChildren(target)
  const editor = new Muya(target, {
    markdown,
    disableHtml: true,
    footnote: true,
    highlightSyntax: true,
    hideQuickInsertHint: true,
    wrapCodeBlocks: true,
  })
  try {
    editor.init({ focus: false })
  } catch (error) {
    editor.destroy()
    throw error
  }

  let revision = 0
  // Unedited input may contain noncanonical tables, line endings or no final newline.
  let cachedMarkdown: string | undefined = markdown
  let pendingComposition = false
  let disposed = false
  const state = (): EditorState => ({ revision, pendingComposition })
  let selectionToken = 0
  let lastSelection = ''
  const token = () => {
    const key = JSON.stringify([revision, pendingComposition, editor.getSelectionState()])
    if (key !== lastSelection) {
      lastSelection = key
      selectionToken++
    }
    return selectionToken
  }
  const toolbar = () => ({
    ...state(),
    mode: 'edit',
    focused: editor.hasFocus(),
    canUndo: editor.canUndo,
    canRedo: editor.canRedo,
    selectionToken: token(),
    ...selectionInfo(editor),
  })
  let scheduled = false
  const publish = () => {
    if (!emit || scheduled || disposed) return
    scheduled = true
    // A hidden web view may never receive a paint between two host requests.
    queueMicrotask(() => {
      scheduled = false
      if (!disposed && !pendingComposition) emit('state', toolbar())
    })
  }
  editor.on('selection-change', publish)
  editor.on('focus', publish)
  editor.on('blur', publish)
  publish()
  const notify = () => {
    publish()
    // Let the current DOM event and Muya transaction finish before calling the host.
    queueMicrotask(() => { if (!disposed) changed(state()) })
  }
  editor.on('json-change', ({ op }) => {
    if (op !== null) {
      cachedMarkdown = undefined
      revision++
      notify()
    }
  })
  const composition = (event: Event) => {
    // An IME can remove the selected range before dispatching compositionstart.
    if (event.type === 'beforeinput' && (!(event instanceof InputEvent)
      || !event.isComposing || event.inputType !== 'deleteByComposition')) return
    const pending = event.type !== 'compositionend'
    if (pendingComposition === pending) return
    pendingComposition = pending
    notify()
  }
  editor.domNode.addEventListener('beforeinput', composition, true)
  editor.domNode.addEventListener('compositionstart', composition, true)
  // Muya registers its commit handler during init. Report completion only after it runs.
  editor.domNode.addEventListener('compositionend', composition)

  return {
    state,
    snapshot(): Snapshot {
      editor.flush()
      cachedMarkdown ??= editor.getMarkdown()
      return { ...state(), markdown: cachedMarkdown }
    },
    command(name: string, args: Record<string, unknown> = {}) {
      if (name === 'style') return setStyle(root, editor, args)
      if (pendingComposition) throw new CommandError('COMPOSITION_PENDING')
      editor.flush()
      if (args.selectionToken !== undefined && args.selectionToken !== token())
        throw new CommandError('STALE_SELECTION')
      if (name === 'state') return toolbar()
      if (name === 'blur') editor.blur()
      else {
        if (!editor.hasFocus() || !editor.getSelectionState()) editor.focus()
        if (name !== 'focus') edit(editor, name, args)
      }
      publish()
    },
    destroy() {
      if (disposed) return
      disposed = true
      editor.domNode.removeEventListener('beforeinput', composition, true)
      editor.domNode.removeEventListener('compositionstart', composition, true)
      editor.domNode.removeEventListener('compositionend', composition)
      editor.destroy()
      root.removeAttribute('data-dark')
      for (const key of ['--paper', '--ink', '--accent']) root.style.removeProperty(key)
    },
  }
}
