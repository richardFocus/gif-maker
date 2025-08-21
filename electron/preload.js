import { contextBridge, ipcRenderer } from 'electron';

window.addEventListener('DOMContentLoaded', () => {
  // minimal preload bootstrap
});

contextBridge.exposeInMainWorld('api', {
  makeGif: (files, delayMs, quality, maxKB) => ipcRenderer.invoke('make-gif', { files, delayMs, quality, maxKB }),
  makeGifFromBuffers: (frames, delayMs, quality, maxKB) => ipcRenderer.invoke('make-gif-from-buffers', { frames, delayMs, quality, maxKB }),
});

