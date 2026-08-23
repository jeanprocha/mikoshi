const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('spike', {
  reportarFps: (fps) => ipcRenderer.send('fps', fps)
})
