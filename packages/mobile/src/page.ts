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

// The host resizes the viewport. Scroll only the part of the caret still below it.
const viewport = window.visualViewport
const viewportHeight = () => viewport?.height ?? window.innerHeight
let previousHeight = viewportHeight()
function revealCaret() {
  const selection = getSelection()
  if (!selection?.isCollapsed || !selection.rangeCount || !root.contains(selection.focusNode)
    || !root.contains(document.activeElement) || (viewport && viewport.scale !== 1)) return
  const node = selection.focusNode
  // A collapsed range in an empty paragraph has no box. The empty line does.
  const caret = node instanceof Element && !node.hasChildNodes() ? node : selection.getRangeAt(0)
  const overflow = caret.getBoundingClientRect().bottom - (viewport?.offsetTop ?? 0) - viewportHeight()
  if (overflow > 0) window.scrollBy(0, Math.ceil(overflow))
}

const resizeTarget = viewport ?? window
resizeTarget.addEventListener('resize', () => {
  const height = viewportHeight()
  if (height < previousHeight) requestAnimationFrame(revealCaret)
  previousHeight = height
})
document.addEventListener('selectionchange', () => {
  const node = getSelection()?.focusNode
  if (node instanceof Element && !node.hasChildNodes()) revealCaret()
})

if (window.top === window) {
  if (new URLSearchParams(location.search).has('demo')) {
    openEditor(root, sample, () => {})
  } else {
    window.muyu = { mount: port => mount(root, port) }
    window.dispatchEvent(new Event('muyu-ready'))
  }
}
