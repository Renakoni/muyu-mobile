import { type Muya, SelectionType } from '@muyajs/core'
import { documentImage, externalLink } from './media'

const formats = ['strong', 'em', 'u', 'del', 'mark', 'sup', 'sub', 'inline_code', 'inline_math', 'clear']
const blocks = [
  'paragraph', 'heading 1', 'heading 2', 'heading 3', 'heading 4', 'heading 5', 'heading 6',
  'ul-bullet', 'ol-order', 'ul-task', 'blockquote', 'pre', 'mathblock', 'html', 'front-matter', 'hr',
  'upgrade heading', 'degrade heading', 'loose-list-item', 'reset-to-paragraph',
]

export class CommandError extends Error {}

export function setStyle(root: HTMLElement, editor: Muya, args: Record<string, unknown>) {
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

export function selectionInfo(editor: Muya) {
  const selected = editor.getSelection()
  const text = selected?.kind === SelectionType.TEXT ? selected.context : null
  const ancestors = selected?.context.affiliation ?? []
  const container = ancestors.find(a => a.listType || /^(blockquote|pre|h[1-6])$/.test(a.type))
  const inTable = selected?.kind === SelectionType.TABLE || ancestors.some(a => a.blockName === 'table')
  let block = inTable ? 'table' : 'paragraph'
  if (container?.listType) block = container.listType === 'order' ? 'ol-order' : 'ul-' + container.listType
  else if (container?.blockName === 'math-block') block = 'mathblock'
  else if (container?.blockName === 'html-block') block = 'html'
  else if (container?.blockName === 'frontmatter') block = 'front-matter'
  else if (container) block = container.type.replace(/^h([1-6])$/, 'heading $1')
  return {
    selection: text?.isCollapsed ? 'caret' : selected?.kind ?? 'none',
    activeFormats: text?.formats.map(f => f.type === 'html_tag' ? f.tag : f.type)
      .filter(type => formats.includes(type)) ?? [],
    href: text?.href && externalLink(text.href) ? text.href : undefined,
    inTable,
    block,
  }
}

export function edit(editor: Muya, name: string, args: Record<string, unknown>) {
  const { text, format, block, action, rows, columns } = args
  switch (name) {
    case 'undo':
    case 'redo':
      return editor[name]()
    case 'selectAll':
      return editor.selectAll('document')
    case 'softBreak':
      if (!editor.insertLineBreak()) throw new CommandError('NO_SELECTION')
      return
    case 'insertText':
      if (typeof text !== 'string') break
      if (!editor.insertText(text)) throw new CommandError('NO_SELECTION')
      return
    case 'link':
    case 'image': {
      const image = name === 'image'
      const target = image ? args.src : args.href
      const label = image ? args.alt : text
      if (typeof target !== 'string' || !(image ? documentImage(target) : externalLink(target))) break
      if (label !== undefined && typeof label !== 'string') break
      const caption = (label ?? (editor.getSelectedText() || (image ? '' : target)))
        .replace(/[\r\n]+/g, ' ').replace(/[\\[\]]/g, '\\$&')
      // Angle delimiters keep the original path intact, including URI escapes.
      const destination = /[\s()]/.test(target) ? '<' + target + '>' : target
      if (!editor.insertText((image ? '!' : '') + '[' + caption + '](' + destination + ')'))
        throw new CommandError('NO_SELECTION')
      return
    }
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
