import { captureTextAnchor } from '@muyajs/core'

// A stored pixel offset drifts when fonts, wrapping or images above the reader
// change. Use a visible block edge, or the text itself for a long paragraph.
export function rememberScroll(root: HTMLElement) {
  const top = window.scrollY
  if (!top) return () => window.scrollTo(0, 0)

  const x = window.innerWidth / 2
  const y = window.innerHeight / 2
  const hit = document.elementFromPoint(x, y)
  const block = hit?.closest('p,li,pre,td,th,h1,h2,h3,h4,h5,h6,blockquote')
  const measure = block && root.contains(block) && block.getBoundingClientRect().top >= 0
    ? () => block.getClientRects()[0]?.top
    : captureTextAnchor(root, x, y)
  const before = measure?.()
  return () => {
    const after = measure?.()
    if (before == null || after == null) window.scrollTo(0, top)
    else window.scrollBy(0, after - before)
  }
}
