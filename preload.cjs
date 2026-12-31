const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('api', {
  ...Object.fromEntries(
    [
      'state',
      'list',
      'history',
      'run',
      'stop',
      'settings',
      'import',
      'export',
      'product',
      'verify',
      'capture',
    ].map((key) => [key, (arg) => ipcRenderer.invoke(key, arg)]),
  ),
  update: (fn) => {
    ipcRenderer.on('update', (_, data) => fn(data))
  },
  error: (fn) => {
    ipcRenderer.on('operation-error', (_, message) => fn(message))
  },
})
