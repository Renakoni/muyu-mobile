import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { basename, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import editor from './package.json' with { type: 'json' }
import core from '../muya/package.json' with { type: 'json' }

const repo = fileURLToPath(new URL('../../', import.meta.url))
const out = join(repo, 'dist/editor')
const licenses = join(out, 'licenses')
await mkdir(licenses, { recursive: true })
for (const path of [
  'LICENSES/Muya.txt',
  'LICENSES/Additional.txt',
  'packages/muya/src/inline/caseFolding.LICENSE.txt',
  'packages/muya/src/assets/styles/fonts/DejaVuSansMono_LICENSE',
  'packages/muya/src/assets/styles/fonts/open-sans-LICENSE.txt',
  'packages/muya/src/assets/styles/fonts/NOTO.md',
]) {
  await copyFile(join(repo, path), join(licenses, basename(path)))
}

// Compare identical assets across hosts without including paths on the build machine.
const files = (await readdir(out, { recursive: true, withFileTypes: true }))
  .filter(entry => entry.isFile())
  .map(entry => relative(out, join(entry.parentPath, entry.name)).split(sep).join('/'))
  .filter(path => path !== 'manifest.json')
  .sort()
const sha256 = data => createHash('sha256').update(data).digest('hex')
const assets = {}
for (const file of files) assets[file] = sha256(await readFile(join(out, file)))
const manifest = {
  version: editor.version,
  protocol: editor.muyuProtocol,
  coreVersion: core.version,
  entry: 'index.html',
  digest: sha256(JSON.stringify(assets)),
  assets,
}
await writeFile(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
console.log('Editor assets:', files.length, manifest.digest)
