import { type DefaultTreeAdapterTypes, parseFragment, serialize } from 'parse5'
import { getEmbeddedMathCss, imageDestinations, type IImageDestination, renderToStaticHTML, sanitizeExportHtml } from '@muyajs/core'
import { embeddedImage } from './media'
import printStyle from './print.css?inline'
import type { Snapshot } from './session'

const printBase = 'https://print.marktext.invalid/image/'
const options = { frontMatter: true, footnote: true, highlightSyntax: true }
const allowedAttributes = new Set([
  'alt', 'title', 'class', 'lang', 'dir', 'colspan', 'rowspan', 'align', 'start', 'aria-label',
  'checked', 'disabled', 'type', 'viewBox', 'preserveAspectRatio', 'd', 'width', 'height', 'encoding',
])

// Keep KaTeX's inline dimensions without passing document CSS or resource URLs to the host.
function dimensions(style: string) {
  return style.split(';').map(s => s.trim()).filter(s =>
    /^(?:(?:min-)?(?:height|width)|top|bottom|left|right|vertical-align|margin-(?:left|right)|border-bottom-width):\s*-?[\d.]+(?:em|ex|px|%)?$/.test(s),
  ).join(';')
}

async function printDocument(markdown: string, images: IImageDestination[]) {
  // Short, inert placeholders keep Markdown parsing independent of URL escapes,
  // spaces, parentheses, or the same URL appearing in a code sample.
  const targets = new Map<string, string>()
  let at = 0
  let input = ''
  for (const { start, end, src } of images) {
    const placeholder = printBase + start
    targets.set(placeholder, printBase + encodeURIComponent(src))
    input += markdown.slice(at, start) + placeholder
    at = end
  }
  input += markdown.slice(at)
  // Parse untrusted markup without creating any live browser elements. A
  // DOMParser can try to fetch a URL before the sanitizer removes its attribute.
  const body = parseFragment(renderToStaticHTML(input.replace(/\r\n?/g, '\n'), { ...options, sanitize: false }))
  let equations = false
  function restrict(parent: DefaultTreeAdapterTypes.ParentNode, math = false) {
    parent.childNodes = parent.childNodes.filter(node => {
      if (!('tagName' in node)) return node.nodeName === '#text'
      const { tagName, attrs } = node
      if (/^(?:style|link|meta|base|script|iframe|embed|object|video|audio|source|template|form|foreignObject|use|image)$/.test(tagName))
        return false
      const equation = math || attrs.some(a => a.name === 'class' && a.value.split(/\s+/).includes('katex'))
      equations ||= equation
      node.attrs = attrs.filter(attr => {
        if (attr.namespace) return false
        if (attr.name === 'src' && tagName === 'img') {
          const target = targets.get(attr.value)
          if (target) attr.value = target
          return !!target || embeddedImage(attr.value)
        }
        if (attr.name === 'style' && equation) {
          attr.value = dimensions(attr.value)
          return !!attr.value
        }
        return allowedAttributes.has(attr.name)
      })
      restrict(node, equation)
      return true
    })
  }
  restrict(body)
  const sanitized = sanitizeExportHtml(serialize(body))
  const math = equations ? await getEmbeddedMathCss() : ''
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${printBase} data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'">
<style>${math}${printStyle}</style></head><body>${sanitized}</body></html>`
}

export async function exportDocument(snapshot: Snapshot, print = false) {
  const images = imageDestinations(snapshot.markdown, options)
  return {
    ...snapshot,
    images,
    ...(print ? { html: await printDocument(snapshot.markdown, images) } : {}),
  }
}
