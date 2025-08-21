import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Jimp = require('jimp');
const GIFEncoder = require('gif-encoder-2');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isDev = process.env.VITE_DEV_SERVER === 'true';

let mainWindow: BrowserWindow | null = null;

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 640,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
    show: false,
  });

  mainWindow.on('ready-to-show', () => mainWindow?.show());

  if (isDev) {
    await mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    await mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('make-gif', async (_event, args: { files: string[]; delayMs?: number }) => {
  const files = args.files;
  const delayMs = args.delayMs ?? 100;
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error('No files provided');
  }

  // Validate file extensions
  const allowed = new Set(['.png', '.jpg', '.jpeg']);
  const cleanPaths = files.filter((f) => allowed.has(path.extname(f).toLowerCase()));
  if (cleanPaths.length === 0) throw new Error('No supported image files.');

  // Load first image to determine dimensions
  const first = await Jimp.read(cleanPaths[0]);
  const width = first.bitmap.width;
  const height = first.bitmap.height;

  const desktop = app.getPath('desktop');
  const outName = `Dropped-${new Date()
    .toISOString()
    .replace(/[:.]/g, '-')}.gif`;
  const outPath = path.join(desktop, outName);

  const writeStream = createWriteStream(outPath);
  const encoder = new GIFEncoder(width, height);
  encoder.setDelay(delayMs);
  encoder.setRepeat(0);
  encoder.setQuality(10);
  encoder.pipe(writeStream);
  encoder.writeHeader();

  async function addFrameFrom(filePath: string) {
    const img = await Jimp.read(filePath);
    if (img.bitmap.width !== width || img.bitmap.height !== height) {
      img.contain(width, height, Jimp.HORIZONTAL_ALIGN_CENTER | Jimp.VERTICAL_ALIGN_MIDDLE);
    }
    const { data } = img.bitmap;
    encoder.addFrame(data);
  }

  for (const p of cleanPaths) {
    await addFrameFrom(p);
  }

  encoder.finish();

  await new Promise((resolve, reject) => {
    writeStream.on('finish', resolve);
    writeStream.on('error', reject);
  });

  return { outPath };
});

