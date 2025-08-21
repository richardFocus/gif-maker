import { defineConfig } from 'vite'
import path from 'node:path'

export default defineConfig({
  root: __dirname,
  // Use relative base so assets and public files resolve under file:// in Electron prod
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    strictPort: true,
  },
})

