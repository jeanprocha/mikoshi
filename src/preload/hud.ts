import { contextBridge, ipcRenderer } from 'electron'
import type { HudApi, MikoshiEvent, SinalAudio } from '../shared/types'

const hud: HudApi = {
  onEvent: (cb) => {
    const listener = (_: unknown, evt: MikoshiEvent): void => cb(evt)
    ipcRenderer.on('mikoshi:event', listener)
    return () => {
      ipcRenderer.removeListener('mikoshi:event', listener)
    }
  },
  onSinal: (cb) => {
    const listener = (_: unknown, sinal: SinalAudio): void => cb(sinal)
    ipcRenderer.on('hud:sinal', listener)
    return () => {
      ipcRenderer.removeListener('hud:sinal', listener)
    }
  },
  definirHover: (hover) => {
    ipcRenderer.send('hud:hover', hover)
  },
  arrastar: (dx, dy) => {
    ipcRenderer.send('hud:arrastar', dx, dy)
  },
  soltarArraste: () => {
    ipcRenderer.send('hud:soltar-arraste')
  },
  abrirConsole: () => {
    ipcRenderer.send('hud:abrir-console')
  }
}

contextBridge.exposeInMainWorld('hud', hud)
