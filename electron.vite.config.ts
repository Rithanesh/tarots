import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { resolve } from 'node:path'

const prodCsp = {
  name: 'prod-csp',
  apply: 'build' as const,
  transformIndexHtml: (html: string) => html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' tarot-asset: data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'" />`)
}

const alias = { '@shared': resolve('shared'), '@': resolve('src') }

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias },
    build: {
      outDir: 'out/main',
      rollupOptions: {
        input: {
          index: resolve('electron/main.ts'),
          inference: resolve('electron/workers/inference.ts')
        }
      }
    }
  },
  preload: {
    // Sandboxed preload cannot require() packages, so bundle everything except electron.
    plugins: [],
    resolve: { alias },
    build: { outDir: 'out/preload', rollupOptions: { input: { index: resolve('electron/preload.ts') } } }
  },
  renderer: {
    root: '.',
    resolve: { alias },
    plugins: [react(), tailwindcss(), prodCsp],
    build: { outDir: 'out/renderer', rollupOptions: { input: resolve('index.html') } }
  }
})
