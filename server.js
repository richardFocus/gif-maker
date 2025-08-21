const fs = require('fs');
const path = require('path');
const { Jimp } = require('jimp');
const GIFEncoder = require('gif-encoder-2');

const TMP_DIR = path.resolve(__dirname, 'tmp');
const OUT_DIR = path.resolve(__dirname, 'out');
const OUT_FILE = path.join(OUT_DIR, 'animated.gif');

function listFirstFourImages(dir) {
  if (!fs.existsSync(dir)) return [];
  const exts = new Set(['.png', '.jpg', '.jpeg', '.bmp']);
  return fs
    .readdirSync(dir)
    .filter((f) => exts.has(path.extname(f).toLowerCase()))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
    .slice(0, 4)
    .map((f) => path.join(dir, f));
}

async function buildGif() {
  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

  const files = listFirstFourImages(TMP_DIR);
  if (files.length < 4) {
    throw new Error('Need at least 4 images in ./tmp');
  }

  // Load first to determine dimensions
  const first = await Jimp.read(files[0]);
  const width = first.bitmap.width;
  const height = first.bitmap.height;

  const encoder = new GIFEncoder(width, height, 'neuquant', true);
  encoder.setRepeat(0); // loop forever
  encoder.setDelay(3000); // 3s per frame
  encoder.setQuality(10);

  // Pipe encoder stream to file BEFORE starting
  const writeStream = fs.createWriteStream(OUT_FILE);
  const readStream = encoder.createReadStream();
  readStream.pipe(writeStream);

  encoder.start();

  const makeFrame = async (img) => {
    // Create a transparent canvas and center the image scaled to fit
    const canvas = new Jimp({ width, height, color: 0x00000000 });
    const iw = img.bitmap.width;
    const ih = img.bitmap.height;
    const scale = Math.min(width / iw, height / ih);
    const nw = Math.max(1, Math.round(iw * scale));
    const nh = Math.max(1, Math.round(ih * scale));
    const resized = img.clone().resize({ w: nw, h: nh });
    const x = Math.round((width - nw) / 2);
    const y = Math.round((height - nh) / 2);
    canvas.composite(resized, x, y);
    return canvas;
  };

  // First frame
  let frame = await makeFrame(first);
  encoder.addFrame(frame.bitmap.data);

  // Remaining frames
  for (let i = 1; i < files.length; i++) {
    const img = await Jimp.read(files[i]);
    frame = await makeFrame(img);
    encoder.addFrame(frame.bitmap.data);
  }

  encoder.finish();

  await new Promise((resolve, reject) => {
    writeStream.on('finish', resolve);
    writeStream.on('error', reject);
  });
}

(async () => {
  try {
    console.log('Building animated GIF from first 4 images in ./tmp ...');
    await buildGif();
    console.log(`Saved: ${OUT_FILE}`);
  } catch (err) {
    console.error('Failed to build GIF:', err.message || err);
    process.exitCode = 1;
  }
})();

