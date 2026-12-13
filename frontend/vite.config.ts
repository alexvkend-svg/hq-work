import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import electron from 'vite-plugin-electron'

export default defineConfig(({ mode }) => {
  const web = mode === 'web'
  return {
    base: web ? '/' : './',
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
