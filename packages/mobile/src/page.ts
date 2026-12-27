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

if (window.top === window) {
  if (new URLSearchParams(location.search).has('demo')) {
    openEditor(root, sample, () => {})
  } else {
    window.muyu = { mount: port => mount(root, port) }
    window.dispatchEvent(new Event('muyu-ready'))
  }
}
