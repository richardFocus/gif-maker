import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('api', {
  makeGif: (files: string[], delayMs?: number, quality?: number, maxKB?: number) =>
    ipcRenderer.invoke('make-gif', { files, delayMs, quality, maxKB }),
  makeGifFromBuffers: (
    frames: { name: string; data: ArrayBuffer }[],
    delayMs?: number,
    quality?: number,
    maxKB?: number
  ) => ipcRenderer.invoke('make-gif-from-buffers', { frames, delayMs, quality, maxKB }),
});

