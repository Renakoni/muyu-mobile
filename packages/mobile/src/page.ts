import { mount, openEditor, type HostPort } from './index'
import sample from '../../../fixtures/roundtrip.md?raw'
import './page.css'

declare global {
  interface Window {
    muyu?: { mount(port: HostPort): () => void }
  }
}

const root = document.getElementById('editor')!
root.addEventListener('click', event => {
  if (event.target instanceof Element && event.target.closest('a')) event.preventDefault()
}, true)

// A model-driven edit (paste, undo, redo) can move the caret without native scrolling.
const viewport = window.visualViewport
const viewportHeight = () => viewport?.height ?? window.innerHeight
let previousHeight = viewportHeight()
let navigationCaret: { node: Node | null, offset: number } | undefined
function revealCaret(beforeResize?: number) {
  const selection = getSelection()
  if (selection && navigationCaret?.node === selection.focusNode && navigationCaret.offset === selection.focusOffset) {
    if (!beforeResize) return
  } else navigationCaret = undefined
  if (!selection?.isCollapsed || !selection.rangeCount || !root.contains(selection.focusNode)
    || !(document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable)
    || root.hasAttribute('data-composing')
    || !root.contains(document.activeElement) || (viewport && viewport.scale !== 1)) return
  const node = selection.focusNode
  // A collapsed range in an empty paragraph has no box. The empty line does.
  const caret = node instanceof Element && !node.hasChildNodes() ? node : selection.getRangeAt(0)
  const rect = caret.getBoundingClientRect()
  if (!rect.height) return
  const top = viewport?.offsetTop ?? 0
  const height = viewportHeight()
  // The reader may have scrolled away before opening a panel. Only follow
  // a caret that intersected the previous viewport, until the next input.
  if (beforeResize && (rect.top >= top + beforeResize || rect.bottom <= top)) return
  // Some IMEs draw preedit text above the keyboard without resizing the viewport.
  const bottom = top + height - Math.min(rect.height, height / 4)
  if (rect.top < top) window.scrollBy(0, Math.floor(rect.top - top))
  else if (rect.bottom > bottom) window.scrollBy(0, Math.ceil(rect.bottom - bottom))
}

const resizeTarget = viewport ?? window
let frame = 0
let settled = 0
function cancelReveal() {
  cancelAnimationFrame(frame)
  clearTimeout(settled)
  settled = 0
}

// A gesture or an outline jump preserves the editing caret. A queued
// selectionchange from the preceding edit must not scroll back to it.
function keepScrollPosition() {
  cancelReveal()
  const selection = getSelection()
  navigationCaret = selection?.isCollapsed && root.contains(selection.focusNode)
    ? { node: selection.focusNode, offset: selection.focusOffset }
    : undefined
}
root.addEventListener('muyu-navigate', keepScrollPosition)

// Some web views scroll again after the final IME resize. Respect a gesture
// or a focus change, but do not treat the browser's own scroll as a gesture.
for (const type of ['touchmove', 'wheel']) {
  document.addEventListener(type, keepScrollPosition, { capture: true, passive: true })
}
for (const type of ['pointerdown', 'focusout', 'beforeinput']) {
  document.addEventListener(type, () => {
    navigationCaret = undefined
    cancelReveal()
  }, { capture: true, passive: true })
}
resizeTarget.addEventListener('resize', () => {
  const height = viewportHeight()
  if (!height) return
  if (height < previousHeight || settled) {
    const before = previousHeight
    cancelReveal()
    frame = requestAnimationFrame(() => revealCaret(before))
    settled = window.setTimeout(() => {
      settled = 0
      revealCaret(before)
    }, 180)
  }
  previousHeight = height
})
document.addEventListener('selectionchange', () => revealCaret())
root.addEventListener('compositionend', () => requestAnimationFrame(() => revealCaret()))

if (window.top === window) {
  if (new URLSearchParams(location.search).has('demo')) {
    openEditor(root, sample, () => {})
  } else {
    window.muyu = { mount: port => mount(root, port) }
    window.dispatchEvent(new Event('muyu-ready'))
  }
}
