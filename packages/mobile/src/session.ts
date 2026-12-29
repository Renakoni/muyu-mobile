import { de, en, es, fr, it, ja, ko, Muya, nl, pl, pt, ru, tr, zhCN, zhTW } from '@muyajs/core'
import { CommandError, edit, selectionInfo, setStyle } from './commands'
import { externalLink, imagePort } from './media'
import { createSearch } from './search'
import { enterSource } from './source'

export const commands = [
  'focus', 'blur', 'undo', 'redo', 'state', 'selectAll', 'insertText', 'softBreak',
  'format', 'paragraph', 'table', 'style', 'mode', 'search', 'find', 'replace', 'outline', 'jump',
  'export', 'link', 'image', 'reloadImages',
]

export interface EditorState {
  revision: number
  pendingComposition: boolean
}

export interface Snapshot extends EditorState {
  markdown: string
}

function editorLocale(tag: unknown = navigator.language || 'en') {
  if (typeof tag !== 'string') throw new CommandError('INVALID_ARGUMENT')
  let locale: Intl.Locale
  try {
    locale = new Intl.Locale(tag)
  } catch {
    throw new CommandError('INVALID_ARGUMENT')
  }
  if (locale.language === 'zh') return locale.maximize().script === 'Hant' ? zhTW : zhCN
  return [de, en, es, fr, it, ja, ko, nl, pl, pt, ru, tr].find(item => item.name === locale.language) ?? en
}

export function openEditor(root: HTMLElement, markdown: string, changed: (state: EditorState) => void,
  emit?: (type: string, fields: object) => void, imageBase?: string, language?: string) {
  const locale = editorLocale(language)
  // Muya replaces its target. Keep the host's mount point stable across sessions.
  const target = document.createElement('div')
  root.replaceChildren(target)
  const images = imagePort(imageBase)
  const started = performance.now()
  const editor = new Muya(target, {
    locale,
    markdown,
    preserveSource: true,
    resolveImageSrc: images.resolve,
    clipboardWriteText: typeof navigator.clipboard?.writeText === 'function'
      ? async text => {
          await navigator.clipboard.writeText(text)
          return true
        }
      : undefined,
    disableHtml: true,
    disablePlantuml: true,
    footnote: true,
    highlightSyntax: true,
    hideQuickInsertHint: true,
    wrapCodeBlocks: true,
  })
  try {
    editor.domNode.lang = locale.name
    // Keep the cost of parsing and constructing the model separate from
    // the initial view in browser traces, without recording document data.
    performance.clearMeasures('muyu-model')
    performance.measure('muyu-model', { start: started })
    editor.init({ focus: false, progressive: true })
  } catch (error) {
    editor.destroy()
    throw error
  }

  let revision = 0
  // Unedited input may contain noncanonical tables, line endings or no final newline.
  let cachedMarkdown: string | undefined = markdown
  let source: ReturnType<typeof enterSource> | undefined
  const search = createSearch(editor)
  let searchId = 0
  const mode = () => source ? 'source' : editor.isReadOnly ? 'read' : 'edit'
  const content = () => cachedMarkdown ??= editor.getMarkdown()
  let pendingComposition = false
  let disposed = false
  const preview = (url: string) => {
    const src = images.original(url)
    if (src && !disposed && !source) emit?.('image', { src })
  }
  editor.on('preview-image', ({ data }) => preview(data))
  editor.on('format-click', ({ formatType, data }) => {
    if (disposed || source) return
    if (formatType === 'link' && data?.href && externalLink(data.href)) emit?.('link', { href: data.href })
    if (formatType === 'image') preview(data)
  })
  const state = (): EditorState => ({ revision, pendingComposition })
  let selectionToken = 0
  let lastSelection = ''
  const token = () => {
    const key = JSON.stringify([revision, pendingComposition, mode(), source?.selection() ?? editor.getSelectionState()])
    if (key !== lastSelection) {
      lastSelection = key
      selectionToken++
    }
    return selectionToken
  }
  const toolbar = () => ({
    ...state(),
    mode: mode(),
    selectionToken: token(),
    ...(source?.toolbar() ?? {
      focused: editor.hasFocus(),
      canUndo: editor.canUndo,
      canRedo: editor.canRedo,
      ...selectionInfo(editor),
    }),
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
  // Model edits do not populate the browser's redo stack. After an intercepted
  // undo the WebView may send only keydown, with no historyRedo beforeinput.
  const historyKey = (event: KeyboardEvent) => {
    if (event.target !== editor.domNode || event.defaultPrevented || editor.isReadOnly || source
      || event.isComposing || pendingComposition || event.altKey || event.ctrlKey === event.metaKey) return
    const key = event.key.toLowerCase()
    if (key !== 'z' && !(key === 'y' && event.ctrlKey && !event.shiftKey)) return
    event.preventDefault()
    if (key === 'y' || event.shiftKey) editor.redo()
    else editor.undo()
  }
  editor.domNode.addEventListener('keydown', historyKey)
  const notify = () => {
    publish()
    // Let the current DOM event and Muya transaction finish before calling the host.
    queueMicrotask(() => { if (!disposed) changed(state()) })
  }
  editor.on('json-change', ({ op, sourceOnly }) => {
    // Returning from source reflects changes already counted by its input events.
    if (!source && (op !== null || sourceOnly)) {
      cachedMarkdown = undefined
      revision++
      notify()
    }
  })
  const sourceInput = (event: Event) => {
    if (!source || event.target !== source.node || pendingComposition) return
    const next = source.markdown()
    if (cachedMarkdown === next) return
    cachedMarkdown = next
    revision++
    notify()
    return true
  }
  const composition = (event: Event) => {
    // An IME can remove the selected range before dispatching compositionstart.
    if (event.type === 'beforeinput' && (!(event instanceof InputEvent)
      || !event.isComposing || event.inputType !== 'deleteByComposition')) return
    const pending = event.type !== 'compositionend'
    if (pendingComposition === pending) return
    pendingComposition = pending
    root.toggleAttribute('data-composing', pending)
    if (pending || !sourceInput(event)) notify()
  }
  root.addEventListener('input', sourceInput)
  root.addEventListener('beforeinput', composition, true)
  root.addEventListener('compositionstart', composition, true)
  // Muya registers its commit handler during init. Report completion only after it runs.
  root.addEventListener('compositionend', composition)

  function changeMode(next: unknown) {
    if (next !== 'edit' && next !== 'read' && next !== 'source') throw new CommandError('INVALID_ARGUMENT')
    if (mode() === next) return
    searchId++
    search.clear(revision, source)
    lastSelection = ''
    if (next === 'source') {
      source = enterSource(editor, content(), publish)
    } else if (source) {
      source.leave(next === 'read')
      source = undefined
    } else {
      if (next === 'read') editor.blur(true, true)
      editor.setReadOnly(next === 'read')
    }
  }

  return {
    state,
    snapshot(): Snapshot {
      editor.flush()
      return { ...state(), markdown: content() }
    },
    command(name: string, args: Record<string, unknown> = {}) {
      if (name === 'style') {
        const language = args.locale === undefined ? undefined : editorLocale(args.locale)
        setStyle(root, editor, args)
        if (language && language.name !== editor.i18n.lang) {
          editor.locale(language)
          editor.domNode.lang = language.name
        }
        return source?.style()
      }
      if (pendingComposition) throw new CommandError('COMPOSITION_PENDING')
      editor.flush()
      if (args.selectionToken !== undefined && args.selectionToken !== token())
        throw new CommandError('STALE_SELECTION')
      if (name === 'state') return toolbar()
      if (name === 'reloadImages') return editor.invalidateImageCache()
      if (name === 'export') {
        if (args.revision !== revision) throw new CommandError('STALE_REVISION')
        if (args.print !== undefined && typeof args.print !== 'boolean') throw new CommandError('INVALID_ARGUMENT')
        const snapshot = { ...state(), markdown: content() }
        const print = args.print
        return import('./export').then(async ({ exportDocument }) => {
          const result = await exportDocument(snapshot, print)
          if (!disposed) editor.flush()
          if (pendingComposition) throw new CommandError('COMPOSITION_PENDING')
          if (snapshot.revision !== revision) throw new CommandError('STALE_REVISION')
          return result
        })
      }
      if (name === 'search' || name === 'find' || name === 'replace') {
        const id = ++searchId
        const run = () => {
          const result = search.run(name, args, revision, source)
          publish()
          return result
        }
        const pending = !source && name === 'search' && args.query ? editor.pendingMount : null
        if (!pending) return run()
        // Never block input and snapshots to render a long document for a
        // query that may already have changed by the time it can be answered.
        const expected = revision
        return pending.then(complete => {
          if (!complete || disposed || id !== searchId) throw new CommandError('STALE_SEARCH')
          editor.flush()
          if (pendingComposition) throw new CommandError('COMPOSITION_PENDING')
          if (revision !== expected) throw new CommandError('STALE_REVISION')
          return run()
        })
      }
      if (!source && name === 'outline') {
        return { items: editor.getTOC().map(({ slug, lvl, content }) => ({ id: slug, level: lvl, text: content })) }
      }
      if (!source && name === 'jump') {
        if (typeof args.id !== 'string') throw new CommandError('INVALID_ARGUMENT')
        searchId++
        if (!editor.revealHeading(args.id)) throw new CommandError('HEADING_NOT_FOUND')
        root.dispatchEvent(new Event('muyu-navigate'))
        return
      }
      if (name === 'mode') changeMode(args.mode)
      else if (source) source.command(name, args)
      else if (name === 'blur') editor.blur()
      else {
        if (editor.isReadOnly && name !== 'selectAll' && name !== 'focus') throw new CommandError('READ_ONLY')
        if (!editor.hasFocus() || !editor.getSelectionState()) editor.focus()
        if (name !== 'focus') edit(editor, name, args)
      }
      publish()
    },
    destroy() {
      if (disposed) return
      disposed = true
      editor.domNode.removeEventListener('keydown', historyKey)
      root.removeEventListener('input', sourceInput)
      root.removeEventListener('beforeinput', composition, true)
      root.removeEventListener('compositionstart', composition, true)
      root.removeEventListener('compositionend', composition)
      source?.remove()
      editor.destroy()
      root.removeAttribute('data-composing')
      root.removeAttribute('data-dark')
      for (const key of ['--paper', '--ink', '--accent']) root.style.removeProperty(key)
    },
  }
}
