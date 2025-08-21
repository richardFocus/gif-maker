import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('api', {
  makeGif: (files: string[], delayMs?: number) => ipcRenderer.invoke('make-gif', { files, delayMs }),
});

