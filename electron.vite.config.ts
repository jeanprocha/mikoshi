import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  main: {},
  preload: {
    build: {
      rollupOptions: {
        // Dois preloads: o console (index.ts) e o overlay do HUD (hud.ts) —
        // janelas distintas, APIs distintas (HudApi é deliberadamente menor).
        input: {
          index: resolve('src/preload/index.ts'),
          hud: resolve('src/preload/hud.ts')
        }
      }
    }
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src')
      }
    },
    plugins: [react(), tailwindcss()],
    build: {
      rollupOptions: {
        // Duas páginas: o console (index.html) e o overlay do HUD (hud.html).
        input: {
          index: resolve('src/renderer/index.html'),
          hud: resolve('src/renderer/hud.html')
        }
      }
    }
  }
})
