/// <reference types="vite/client" />

// Declare the API exposed by preload.ts
declare global {
  interface Window {
    api: {
      makeGif: (files: string[], delayMs?: number) => Promise<{ outPath: string }>
      makeGifFromBuffers: (frames: { name: string; data: ArrayBuffer }[], delayMs?: number) => Promise<{ outPath: string }>
    }
  }
}

export {}

