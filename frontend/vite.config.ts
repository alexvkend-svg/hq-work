import fs from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import electron from 'vite-plugin-electron'

function readAppVersion(): string {
  try {
    const vPath = path.resolve(__dirname, '../version.json')
    if (fs.existsSync(vPath)) {
      const parsed = JSON.parse(fs.readFileSync(vPath, 'utf-8'))
      if (parsed?.version) return String(parsed.version)
    }
  } catch {
    // ignore
  }
  return '1.01'
}

export default defineConfig(({ mode }) => {
  const web = mode === 'web'
  const appVersion = readAppVersion()
  return {
    base: web ? '/' : './',
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
    },
    plugins: [
      react(),
      ...(web
        ? []
        : [
            electron([
              {
                entry: 'electron/main.ts',
                vite: {
                  build: {
                    outDir: 'dist-electron',
                    emptyOutDir: false,
                    rollupOptions: { external: ['electron'] },
                  },
                },
              },
              {
                entry: 'electron/preload.ts',
                onstart: (o) => o.reload(),
                vite: { build: { outDir: 'dist-electron', emptyOutDir: false } },
              },
            ]),
          ]),
    ],
    build: { chunkSizeWarningLimit: 1600 },
  }
})
