import { Muya } from '@muyajs/core'

export interface EditorState {
  revision: number
  pendingComposition: boolean
}

export interface Snapshot extends EditorState {
  markdown: string
}

export function openEditor(root: HTMLElement, markdown: string, changed: (state: EditorState) => void) {
  // Muya replaces its target. Keep the host's mount point stable across sessions.
  const target = document.createElement('div')
  root.replaceChildren(target)
  const editor = new Muya(target, {
    markdown,
    disableHtml: true,
    footnote: true,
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
  let pendingComposition = false
  let disposed = false
  const state = (): EditorState => ({ revision, pendingComposition })
  const notify = () => {
    // Let the current DOM event and Muya transaction finish before calling the host.
    queueMicrotask(() => { if (!disposed) changed(state()) })
  }
  editor.on('json-change', ({ op }) => {
    if (op !== null) {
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
      return { ...state(), markdown: editor.getMarkdown() }
    },
    command(name: 'focus' | 'undo' | 'redo') {
      editor.flush()
      editor[name]()
    },
    destroy() {
      if (disposed) return
      disposed = true
      editor.domNode.removeEventListener('beforeinput', composition, true)
      editor.domNode.removeEventListener('compositionstart', composition, true)
      editor.domNode.removeEventListener('compositionend', composition)
      editor.destroy()
    },
  }
}
