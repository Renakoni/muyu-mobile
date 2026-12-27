import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const project = fileURLToPath(new URL('.', import.meta.url))
const source = join(project, '../../dist/editor')
const raw = join(project, 'entry/src/main/resources/rawfile')
const output = join(raw, 'editor')
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const manifest = readFileSync(join(source, 'manifest.json'))
const { assets, digest } = JSON.parse(manifest)
if (!assets['index.html'] || hash(JSON.stringify(assets)) !== digest) {
  throw new Error('Invalid editor manifest. Run pnpm build at the repository root.')
}

// Verify the entire bundle before replacing the previous generated directory.
const files = new Map()
for (const [name, expected] of Object.entries(assets)) {
  if (!name.split('/').every(part => /^[\w-][\w.-]*$/.test(part))) {
    throw new Error('Unsafe editor asset path: ' + name)
  }
  const bytes = readFileSync(join(source, name))
  if (hash(bytes) !== expected) throw new Error('Editor asset mismatch: ' + name)
  files.set(name, bytes)
}

rmSync(output, { recursive: true, force: true })
for (const [name, bytes] of files) {
  const file = join(output, name)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, bytes)
}
writeFileSync(join(output, 'manifest.json'), manifest)
copyFileSync(join(project, '../../fixtures/roundtrip.md'), join(raw, 'roundtrip.md'))
console.log('HarmonyOS editor assets:', files.size, digest)
