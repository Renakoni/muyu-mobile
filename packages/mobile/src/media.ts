export function embeddedImage(src: string) {
  return /^data:image\/(?:png|jpeg|webp|gif|bmp|avif);base64,[a-z\d+/=]+$/i.test(src)
}

export function documentImage(src: string) {
  if (!src.trim() || /[\u0000-\u001f\u007f<>\\]/.test(src)) return false
  if (/^marktext-image:\/\/[\w-]+\/.+/.test(src)) return true
  try {
    const path = decodeURIComponent(src)
    return !path.startsWith('/') && !/[:\\\u0000-\u001f\u007f]/.test(path) && !path.split('/').includes('..')
  } catch {
    return false
  }
}

export function externalLink(href: string) {
  if (/[\s<>\\\u0000-\u001f\u007f]/.test(href) || /%(?![\da-f]{2})/i.test(href)) return false
  if (/^(?:tel|mailto):[^/]/i.test(href)) return !/%(?:0[\da-f]|1[\da-f]|7f)/i.test(href)
  if (!/^https?:\/\/[^/]/i.test(href)) return false
  try {
    return !!new URL(href).hostname
  } catch {
    return false
  }
}

export function imagePort(imageBase?: string) {
  const base = imageBase && new URL(imageBase, document.baseURI).href
  const resolve = (src: string) => {
    if (embeddedImage(src)) return src
    return base && documentImage(src) ? base + encodeURIComponent(src) : null
  }
  return {
    resolve,
    original(url: string) {
      if (!base || !url.startsWith(base)) return
      try {
        const src = decodeURIComponent(url.slice(base.length))
        if (resolve(src) === url) return src
      } catch {
        return
      }
    },
  }
}
