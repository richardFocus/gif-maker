import { app, BrowserWindow, ipcMain, Menu } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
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
  // Resolve icon path for dev and production. In production the file must be included in build files.
  const iconPath = isDev
    ? path.join(process.cwd(), 'public', 'logo.jpg')
    : path.join(app.getAppPath(), 'public', 'logo.jpg');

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
    icon: iconPath,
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
  const userQuality = args.quality; // 1 (best) .. 30 (fastest/worse)
  const maxKB = args.maxKB ?? 150;
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error('No files provided');
  }

  const allowed = new Set(['.png', '.jpg', '.jpeg']);
  const cleanPaths = files.filter((f) => allowed.has(path.extname(f).toLowerCase()));
  if (cleanPaths.length === 0) throw new Error('No supported image files.');

  const Jimp = await getJimp();
  const first = await Jimp.read(cleanPaths[0]);
  const baseWidth = first.bitmap.width;
  const baseHeight = first.bitmap.height;

  const desktop = app.getPath('desktop');
  const outName = `Dropped-${new Date().toISOString().replace(/[:.]/g, '-')}.gif`;
  const finalOutPath = path.join(desktop, outName);

  async function encodeTo(tempPath, scale = 1, quality = 10) {
    const width = Math.max(1, Math.floor(baseWidth * scale));
    const height = Math.max(1, Math.floor(baseHeight * scale));
    const writeStream = createWriteStream(tempPath);
    const encoder = new GIFEncoder(width, height);
    encoder.start();
    encoder.setDelay(delayMs);
    encoder.setRepeat(0);
    encoder.setQuality(Math.min(30, Math.max(1, quality)));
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
  }

  // Map user quality to initial resolution scale so slider affects size immediately.
  // 1 (lowest quality) => ~0.4x scale, 30 (highest quality) => ~1.0x scale
  let quality = userQuality ?? 10;
  let scale = 1.0;
  if (typeof userQuality === 'number') {
    const q = Math.min(30, Math.max(1, userQuality));
    const step = 0.6 / 29; // from 0.4..1.0 across 29 steps
    const mapped = 0.4 + (q - 1) * step;
    scale = Math.max(0.4, Math.min(1.0, mapped));
  }

  // Iteratively try to meet size ≤ maxKB by tweaking quality (color sampling) and scale
  const tmpBase = path.join(app.getPath('temp'), `gif-maker-${Date.now()}`);
  let attempt = 0;
  let outPath = '';
  while (true) {
    attempt++;
    outPath = `${tmpBase}-attempt${attempt}.gif`;
    await encodeTo(outPath, scale, quality);
    const stat = await fs.stat(outPath);
    const sizeKB = Math.ceil(stat.size / 1024);
    if (sizeKB <= maxKB || (scale <= 0.3 && quality >= 30)) {
      break;
    }
    // Tighten: first increase quality value up to 30, then scale down by 10%
    if (quality < 30) {
      quality = Math.min(30, quality + 5);
    } else {
      scale = Math.max(0.3, Math.round((scale * 0.9) * 100) / 100);
    }
  }

  // Move the last acceptable temp file to Desktop final path
  await fs.rename(outPath, finalOutPath).catch(async () => {
    // If rename across devices fails, fallback to copy+unlink
    const data = await fs.readFile(outPath);
    await fs.writeFile(finalOutPath, data);
    await fs.unlink(outPath).catch(() => {});
  });

  return { outPath: finalOutPath };
});

ipcMain.handle('make-gif-from-buffers', async (_event, args) => {
  try {
    const frames = args.frames; // [{ name: string, data: ArrayBuffer }]
    const delayMs = args.delayMs ?? 100;
    const userQuality = args.quality; // 1..30 (lower is better)
    const maxKB = args.maxKB ?? 150;
    if (!Array.isArray(frames) || frames.length === 0) {
      throw new Error('No frames provided');
    }

    const Jimp = await getJimp();
    const firstBuf = Buffer.isBuffer(frames[0].data) ? frames[0].data : Buffer.from(frames[0].data);
    const firstImg = await Jimp.read(firstBuf);
    const baseWidth = firstImg.bitmap.width;
    const baseHeight = firstImg.bitmap.height;

    const desktop = app.getPath('desktop');
    const outName = `Dropped-${new Date().toISOString().replace(/[:.]/g, '-')}.gif`;
    const finalOutPath = path.join(desktop, outName);

    async function encodeTo(tempPath, scale = 1, quality = 10) {
      const width = Math.max(1, Math.floor(baseWidth * scale));
      const height = Math.max(1, Math.floor(baseHeight * scale));
      const writeStream = createWriteStream(tempPath);
      const encoder = new GIFEncoder(width, height);
      encoder.start();
      encoder.setDelay(delayMs);
      encoder.setRepeat(0);
      encoder.setQuality(Math.min(30, Math.max(1, quality)));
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
    }

    // Map user quality to initial resolution scale so slider affects size immediately.
    // 1 (lowest quality) => ~0.4x scale, 30 (highest quality) => ~1.0x scale
    let quality = userQuality ?? 10;
    let scale = 1.0;
    if (typeof userQuality === 'number') {
      const q = Math.min(30, Math.max(1, userQuality));
      const step = 0.6 / 29; // from 0.4..1.0 across 29 steps
      const mapped = 0.4 + (q - 1) * step;
      scale = Math.max(0.4, Math.min(1.0, mapped));
    }

    const tmpBase = path.join(app.getPath('temp'), `gif-maker-${Date.now()}`);
    let attempt = 0;
    let outPath = '';
    while (true) {
      attempt++;
      outPath = `${tmpBase}-attempt${attempt}.gif`;
      await encodeTo(outPath, scale, quality);
      const stat = await fs.stat(outPath);
      const sizeKB = Math.ceil(stat.size / 1024);
      if (sizeKB <= maxKB || (scale <= 0.3 && quality >= 30)) {
        break;
      }
      if (quality < 30) {
        quality = Math.min(30, quality + 5);
      } else {
        scale = Math.max(0.3, Math.round((scale * 0.9) * 100) / 100);
      }
    }

    await fs.rename(outPath, finalOutPath).catch(async () => {
      const data = await fs.readFile(outPath);
      await fs.writeFile(finalOutPath, data);
      await fs.unlink(outPath).catch(() => {});
    });

    return { outPath: finalOutPath };
  } catch (err) {
    console.error('make-gif-from-buffers failed:', err);
    throw err;
  }
});

