import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  cacheDir: '../../.cache/vite-mobile',
  build: {
    outDir: '../../dist/editor',
    emptyOutDir: true,
    target: 'es2020',
    license: { fileName: 'licenses/dependencies.json' },
  },
})
