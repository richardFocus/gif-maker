import { app, BrowserWindow, ipcMain, Menu } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWriteStream } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const GIFEncoder = require('gif-encoder-2');

let _jimpModPromise = null;
async function getJimp() {
  if (!_jimpModPromise) _jimpModPromise = import('jimp');
  const mod = await _jimpModPromise;
  return mod.default || mod.Jimp || mod;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isDev = process.env.VITE_DEV_SERVER === 'true';

let mainWindow = null;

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
    autoHideMenuBar: true,
    show: false,
  });

  // Remove menu bar entirely
  Menu.setApplicationMenu(null);
  mainWindow.setMenuBarVisibility(false);
  mainWindow.on('ready-to-show', () => mainWindow?.show());

  if (isDev) {
    await mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    const indexPath = path.join(app.getAppPath(), 'dist', 'index.html');
    mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
      console.error('Renderer failed to load:', { code, desc, url, indexPath });
    });
    await mainWindow.loadFile(indexPath);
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

ipcMain.handle('make-gif', async (_event, args) => {
  const files = args.files;
  const delayMs = args.delayMs ?? 100;
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error('No files provided');
  }

  const allowed = new Set(['.png', '.jpg', '.jpeg']);
  const cleanPaths = files.filter((f) => allowed.has(path.extname(f).toLowerCase()));
  if (cleanPaths.length === 0) throw new Error('No supported image files.');

  const Jimp = await getJimp();
  const first = await Jimp.read(cleanPaths[0]);
  const width = first.bitmap.width;
  const height = first.bitmap.height;

  const desktop = app.getPath('desktop');
  const outName = `Dropped-${new Date().toISOString().replace(/[:.]/g, '-')}.gif`;
  const outPath = path.join(desktop, outName);

  const writeStream = createWriteStream(outPath);
  const encoder = new GIFEncoder(width, height);
  encoder.start();
  encoder.setDelay(delayMs);
  encoder.setRepeat(0);
  encoder.setQuality(10);
  encoder.createReadStream().pipe(writeStream);

  async function addFrameFrom(filePath) {
    const Jimp = await getJimp();
    const img = await Jimp.read(filePath);
    if (img.bitmap.width !== width || img.bitmap.height !== height) {
      img.contain({ w: width, h: height, alignX: Jimp.HORIZONTAL_ALIGN_CENTER, alignY: Jimp.VERTICAL_ALIGN_MIDDLE });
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

ipcMain.handle('make-gif-from-buffers', async (_event, args) => {
  try {
    const frames = args.frames; // [{ name: string, data: ArrayBuffer }]
    const delayMs = args.delayMs ?? 100;
    if (!Array.isArray(frames) || frames.length === 0) {
      throw new Error('No frames provided');
    }

    // Determine dimensions from first frame
    const Jimp = await getJimp();
    const firstBuf = Buffer.isBuffer(frames[0].data) ? frames[0].data : Buffer.from(frames[0].data);
    const firstImg = await Jimp.read(firstBuf);
    const width = firstImg.bitmap.width;
    const height = firstImg.bitmap.height;

    const desktop = app.getPath('desktop');
    const outName = `Dropped-${new Date().toISOString().replace(/[:.]/g, '-')}.gif`;
    const outPath = path.join(desktop, outName);

    const writeStream = createWriteStream(outPath);
    const encoder = new GIFEncoder(width, height);
    encoder.start();
    encoder.setDelay(delayMs);
    encoder.setRepeat(0);
    encoder.setQuality(10);
    encoder.createReadStream().pipe(writeStream);

    for (const frame of frames) {
      const buf = Buffer.isBuffer(frame.data) ? frame.data : Buffer.from(frame.data);
      const img = await Jimp.read(buf);
      if (img.bitmap.width !== width || img.bitmap.height !== height) {
        img.contain({ w: width, h: height, alignX: Jimp.HORIZONTAL_ALIGN_CENTER, alignY: Jimp.VERTICAL_ALIGN_MIDDLE });
      }
      const { data } = img.bitmap;
      encoder.addFrame(data);
    }

    encoder.finish();

    await new Promise((resolve, reject) => {
      writeStream.on('finish', resolve);
      writeStream.on('error', reject);
    });

    return { outPath };
  } catch (err) {
    console.error('make-gif-from-buffers failed:', err);
    throw err;
  }
});

