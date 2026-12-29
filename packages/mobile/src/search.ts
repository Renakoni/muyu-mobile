import { matchString, type ISearchOption, type Muya } from '@muyajs/core'
import { CommandError } from './commands'
import type { enterSource } from './source'
import { rememberScroll } from './viewport'

type Source = ReturnType<typeof enterSource>
const empty = { count: 0, index: -1 }

function savePosition(editor: Muya, source?: Source) {
  if (source) {
    const { node } = source
    const { selectionStart, selectionEnd, selectionDirection, scrollTop } = node
    return () => {
      node.setSelectionRange(selectionStart, selectionEnd, selectionDirection)
      node.scrollTop = scrollTop
    }
  }
  const selection = editor.getSelectionState()
  const restoreScroll = rememberScroll(editor.domNode)
  return () => {
    editor.setSelection(selection)
    restoreScroll()
  }
}

export function createSearch(editor: Muya) {
  let query = ''
  let options: ISearchOption = {}
  let index = -1
  let saved: { revision: number, restore: () => void } | undefined

  function clear(revision: number, source?: Source) {
    if (!saved) return empty
    if (!source) editor.search('', { selectHighlight: false })
    if (saved.revision === revision) saved.restore()
    saved = undefined
    query = ''
    index = -1
    return empty
  }

  function searchSource(source: Source, step: number, replacement?: string, all?: boolean) {
    const { node } = source
    const text = node.value
    let matches = matchString(text, query, options)
    if (replacement !== undefined && matches.length) {
      const range = all ? matches : [matches[index] ?? matches[0]]
      const start = range[0].index
      let end = start
      let insert = ''
      for (const match of range) {
        insert += text.slice(end, match.index) + replacement
        end = match.index + match.match.length
      }
      node.setSelectionRange(start, end)
      source.command('insertText', { text: insert })
      matches = matchString(node.value, query, options)
    }
    const count = matches.length
    index = count ? (Math.min(index, count - 1) + step + count) % count : -1
    const match = matches[index]
    if (match) source.selectMatch(match.index, match.index + match.match.length)
    return { count, index }
  }

  function run(name: string, args: Record<string, unknown>, revision: number, source?: Source) {
    const { direction, replacement, all = false, caseSensitive = false, wholeWord = false } = args
    if (name === 'search') {
      if (typeof args.query !== 'string' || typeof caseSensitive !== 'boolean' || typeof wholeWord !== 'boolean')
        throw new CommandError('INVALID_ARGUMENT')
    } else if (name === 'find') {
      if (direction !== 'next' && direction !== 'previous') throw new CommandError('INVALID_ARGUMENT')
    } else {
      if (!source && editor.isReadOnly) throw new CommandError('READ_ONLY')
      if (typeof replacement !== 'string' || typeof all !== 'boolean') throw new CommandError('INVALID_ARGUMENT')
    }

    // A native search field is outside the document. Selecting a result must
    // not silently refocus an inactive contenteditable and open the IME.
    const active = document.activeElement
    try {
      if (name === 'search' && typeof args.query === 'string') {
        if (!args.query) return clear(revision, source)
        saved ??= { revision, restore: savePosition(editor, source) }
        query = args.query
        index = 0
        options = { isCaseSensitive: !!caseSensitive, isWholeWord: !!wholeWord, selectHighlight: true }
      }
      if (!query) return empty
      if (source) {
        const step = name === 'find' ? direction === 'next' ? 1 : -1 : 0
        return searchSource(source, step, name === 'replace' ? String(replacement) : undefined, !!all)
      }
      const result = name === 'search'
        ? editor.search(query, options)
        : name === 'find'
          ? editor.find(direction === 'next' ? 'next' : 'previous')
          : editor.transact(() => editor.replace(String(replacement), { isSingle: !all }))
      result?.revealMatch()
      return result ? { count: result.matches.length, index: result.index } : empty
    } finally {
      if (active instanceof HTMLElement && active !== document.activeElement && active.isConnected) {
        if (active === document.body) {
          if (source) source.node.blur()
          else editor.blur()
        } else active.focus({ preventScroll: true })
      }
    }
  }

  return { run, clear }
}
