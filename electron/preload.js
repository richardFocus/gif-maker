import { contextBridge, ipcRenderer } from 'electron';

window.addEventListener('DOMContentLoaded', () => {
  // minimal preload bootstrap
});

contextBridge.exposeInMainWorld('api', {
  makeGif: (files, delayMs) => ipcRenderer.invoke('make-gif', { files, delayMs }),
  makeGifFromBuffers: (frames, delayMs) => ipcRenderer.invoke('make-gif-from-buffers', { frames, delayMs }),
});

