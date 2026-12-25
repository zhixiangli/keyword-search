import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(SCRIPT_DIR, '..');
const REPO_ROOT = path.resolve(WEB_DIR, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');

const OG_WIDTH = 1280;
const OG_HEIGHT = 640;

const PUBLIC_FILES = [
  'index.html',
  'styles.css',
  'app.js',
  'automaton.js',
  'layout.js',
  'favicon.svg',
  'og.svg',
  'robots.txt',
  'sitemap.xml',
  'llms.txt',
];

function commandExists(cmd) {
  const res = spawnSync('which', [cmd], { stdio: 'ignore' });
  return res.status === 0;
}

function renderOgPng(svgPath, pngPath) {
  if (commandExists('rsvg-convert')) {
    const res = spawnSync(
      'rsvg-convert',
      ['-w', String(OG_WIDTH), '-h', String(OG_HEIGHT), '-f', 'png', '-o', pngPath, svgPath],
      { encoding: 'utf8' },
    );
    if (res.status === 0 && fs.existsSync(pngPath)) return 'rsvg-convert';
    console.warn(`rsvg-convert failed: ${res.stderr}`);
  }

  if (commandExists('resvg')) {
    const res = spawnSync(
      'resvg',
      ['-w', String(OG_WIDTH), '-h', String(OG_HEIGHT), svgPath, pngPath],
      { encoding: 'utf8' },
    );
    if (res.status === 0 && fs.existsSync(pngPath)) return 'resvg';
    console.warn(`resvg failed: ${res.stderr}`);
  }

  const chromeCandidates = [process.env.CHROME_BIN, 'google-chrome', 'chromium', 'chromium-browser'].filter(Boolean);
  for (const bin of chromeCandidates) {
    if (!commandExists(bin)) continue;
    const res = spawnSync(
      bin,
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-gpu',
        '--disable-dev-shm-usage',
        '--hide-scrollbars',
        '--force-device-scale-factor=1',
        `--window-size=${OG_WIDTH},${OG_HEIGHT}`,
        `--screenshot=${pngPath}`,
        pathToFileURL(svgPath).href,
      ],
      { encoding: 'utf8', timeout: 30000 },
    );
    if (res.status === 0 && fs.existsSync(pngPath)) return bin;
    console.warn(`${bin} screenshot failed: ${res.stderr}`);
  }

  for (const bin of ['magick', 'convert']) {
    if (!commandExists(bin)) continue;
    const res = spawnSync(
      bin,
      ['-background', '#0b1120', svgPath, '-resize', `${OG_WIDTH}x${OG_HEIGHT}!`, pngPath],
      { encoding: 'utf8' },
    );
    if (res.status === 0 && fs.existsSync(pngPath)) return bin;
    console.warn(`${bin} failed: ${res.stderr}`);
  }

  throw new Error(
    'Unable to render dist/og.png: install rsvg-convert (librsvg2-bin), resvg, google-chrome, or imagemagick.',
  );
}

function verifyPngDimensions(pngPath, expectedWidth, expectedHeight) {
  const buf = fs.readFileSync(pngPath);
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 24 || !buf.subarray(0, 8).equals(sig)) {
    throw new Error(`${pngPath} is not a valid PNG file.`);
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width !== expectedWidth || height !== expectedHeight) {
    throw new Error(`${pngPath} dimensions are ${width}x${height}, expected ${expectedWidth}x${expectedHeight}.`);
  }
  return buf.length;
}

fs.rmSync(DIST_DIR, { recursive: true, force: true });
fs.mkdirSync(DIST_DIR, { recursive: true });

for (const file of PUBLIC_FILES) {
  const src = path.join(WEB_DIR, file);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing required public file: ${src}`);
  }
  fs.copyFileSync(src, path.join(DIST_DIR, file));
}

fs.writeFileSync(path.join(DIST_DIR, '.nojekyll'), '');

const svgPath = path.join(WEB_DIR, 'og.svg');
const pngPath = path.join(DIST_DIR, 'og.png');
const renderer = renderOgPng(svgPath, pngPath);
const pngBytes = verifyPngDimensions(pngPath, OG_WIDTH, OG_HEIGHT);

console.log(
  `Built ${DIST_DIR}: ${PUBLIC_FILES.length} static files + .nojekyll + og.png (${OG_WIDTH}x${OG_HEIGHT}, ${pngBytes} bytes via ${renderer}).`,
);
