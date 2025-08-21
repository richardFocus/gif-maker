const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  makeGif: (files, delayMs) => ipcRenderer.invoke('make-gif', { files, delayMs }),
  makeGifFromBuffers: (frames, delayMs) => ipcRenderer.invoke('make-gif-from-buffers', { frames, delayMs }),
});

