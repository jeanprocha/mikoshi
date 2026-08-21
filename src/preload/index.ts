import { contextBridge, ipcRenderer } from 'electron'
import type { MikoshiApi, MikoshiEvent } from '../shared/types'

const mikoshi: MikoshiApi = {
  send: (text) => {
    ipcRenderer.send('chat:send', text)
  },
  respondTool: (id, approved) => {
    ipcRenderer.send('chat:tool-response', { id, approved })
  },
  interrupt: () => {
    ipcRenderer.send('chat:interrupt')
  },
  onEvent: (cb) => {
    const listener = (_: unknown, evt: MikoshiEvent): void => cb(evt)
    ipcRenderer.on('mikoshi:event', listener)
    return () => {
      ipcRenderer.removeListener('mikoshi:event', listener)
    }
  }
}

contextBridge.exposeInMainWorld('mikoshi', mikoshi)
