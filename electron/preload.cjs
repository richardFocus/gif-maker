const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  makeGif: (files, delayMs, quality, maxKB) => ipcRenderer.invoke('make-gif', { files, delayMs, quality, maxKB }),
  makeGifFromBuffers: (frames, delayMs, quality, maxKB) => ipcRenderer.invoke('make-gif-from-buffers', { frames, delayMs, quality, maxKB }),
});

