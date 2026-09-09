import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  main: {},
  preload: {
    build: {
      rollupOptions: {
        // [orb hiberna — 7.8.2] O preload do HUD (hud.ts) saiu do build — o
        // orb não sobe mais (docs/G7.8-PALCO.md §7.8.2). Arquivo intacto,
        // só fora da entrada; religar é descomentar a linha abaixo.
        input: {
          index: resolve('src/preload/index.ts')
          // hud: resolve('src/preload/hud.ts')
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
        // [orb hiberna — 7.8.2] hud.html saiu do build junto com o preload —
        // é o que remove o custo real (nada de hud/** é compilado).
        input: {
          index: resolve('src/renderer/index.html'),
          // A mesa (docs/G9-CABINE.md §4 9.5) — servida por `src/main/mesa.ts`,
          // não pelo Electron. Sem preload nem contextBridge: por isso não tem
          // entrada equivalente no bloco `preload` acima.
          mesa: resolve('src/renderer/mesa.html')
          // hud: resolve('src/renderer/hud.html')
        }
      }
    }
  }
})
