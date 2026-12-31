#!/usr/bin/env node
// Generates both raw QR assets (private/qr/qr.svg, private/qr/qr.png) and a
// print-ready 1:1 (2400x2400, 300 DPI) Van Gogh gilded themed QR card
// (private/qr/bir_yolculuk_qr_1x1.png).
//
// Usage: node scripts/make-qr.mjs <URL> [bg_image_path] [extra_copy_path]

import QRCode from 'qrcode';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const url = process.argv[2];
const bgArg = process.argv[3];
const extraCopy = process.argv[4];

if (!url) {
  console.error('Usage: node scripts/make-qr.mjs <URL> [bg_image_path] [extra_copy_path]');
  process.exit(1);
}

const ROOT = process.cwd();
const outDir = path.join(ROOT, 'private', 'qr');
await fs.mkdir(outDir, { recursive: true });

const svg = await QRCode.toString(url, {
  type: 'svg',
  errorCorrectionLevel: 'H',
  margin: 3,
  color: { dark: '#0c1726', light: '#f6ecd2' },
});
await fs.writeFile(path.join(outDir, 'qr.svg'), svg);

const qrPng = path.join(outDir, 'qr.png');
await QRCode.toFile(qrPng, url, {
  errorCorrectionLevel: 'H',
  width: 1180,
  margin: 3,
  color: { dark: '#0c1726', light: '#f6ecd2' },
});

const framePng = path.join(ROOT, 'public', 'frames', 'frame_gilt.png');
const defaultBg = path.join(ROOT, 'private', 'painted', 'plate_final.jpg');
const bgPath = bgArg || defaultBg;
const cardPng = path.join(outDir, 'bir_yolculuk_qr_1x1.png');

const FF = '/Users/sahinkilinc/.local/share/media-tools/envs/media/bin/ffmpeg';

// Render crisp SVG text overlays (no system font issues; Georgia/Cormorant serif style)
const headerSvg = path.join(outDir, '_header.svg');
const footerSvg = path.join(outDir, '_footer.svg');

await fs.writeFile(
  headerSvg,
  `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="360" viewBox="0 0 2400 360">
    <defs>
      <filter id="sh" x="-10%" y="-10%" width="120%" height="120%">
        <feDropShadow dx="0" dy="6" stdDeviation="12" flood-color="#040a14" flood-opacity="0.95"/>
      </filter>
    </defs>
    <text x="1200" y="215" text-anchor="middle"
      font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-size="126"
      letter-spacing="10" fill="#f6ecd2" filter="url(#sh)">Bir Yolculuk</text>
    <line x1="820" y1="274" x2="1580" y2="274" stroke="#f2c94c" stroke-width="4" stroke-opacity="0.85"/>
    <circle cx="1200" cy="274" r="9" fill="#f2c94c"/>
  </svg>`
);

await fs.writeFile(
  footerSvg,
  `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="280" viewBox="0 0 2400 280">
    <defs>
      <filter id="sh2" x="-10%" y="-10%" width="120%" height="120%">
        <feDropShadow dx="0" dy="4" stdDeviation="8" flood-color="#040a14" flood-opacity="0.9"/>
      </filter>
    </defs>
    <rect x="760" y="62" width="880" height="114" rx="57"
      fill="#0c1726" fill-opacity="0.84" stroke="#f2c94c" stroke-opacity="0.72" stroke-width="4"/>
    <text x="1200" y="137" text-anchor="middle"
      font-family="Georgia, 'Times New Roman', serif" font-size="56"
      letter-spacing="6" fill="#f6ecd2" filter="url(#sh2)">Kameranı Okut</text>
  </svg>`
);

const borderSvg = path.join(outDir, '_border.svg');
await fs.writeFile(
  borderSvg,
  `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="2400" viewBox="0 0 2400 2400">
    <rect x="64" y="64" width="2272" height="2272" fill="none" stroke="#f2c94c" stroke-opacity="0.75" stroke-width="5"/>
    <rect x="84" y="84" width="2232" height="2232" fill="none" stroke="#f2c94c" stroke-opacity="0.38" stroke-width="2"/>
  </svg>`
);

// Compose 2400x2400 square print card:
// [0] Starry Night impasto background -> edge-to-edge 2400x2400 + gentle vignette
// [1] Thin gilded double-hairline outer border (leaves generous breathing room)
// [2] Crisp QR code (1160x1160) on parchment inside ONE hero gilded Van Gogh frame
// [3] Inner gilded Van Gogh frame (1520x1520)
// [4] Header SVG at y=110
// [5] Footer SVG at y=2015
const filterComplex = [
  '[0:v]scale=2400:2400:force_original_aspect_ratio=increase,crop=2400:2400,vignette=PI/4.2[bg]',
  '[bg][1:v]overlay=0:0[c1]',
  // Soft dark drop shadow behind center frame
  'color=c=0x040a14@0.68:s=1544x1544,format=rgba[shadow]',
  '[c1][shadow]overlay=428:466[c2]',
  // Parchment base behind QR
  'color=c=0xf6ecd2:s=1240x1240,format=rgba[parch]',
  '[c2][parch]overlay=580:600[c3]',
  // Crisp QR code centered inside parchment
  '[2:v]scale=1160:1160:flags=neighbor[qr]',
  '[c3][qr]overlay=620:640[c4]',
  // Hero gilded Van Gogh frame hugging the QR
  '[3:v]scale=1520:1520[inner_frame]',
  '[c4][inner_frame]overlay=440:460[c5]',
  // Typography overlays
  '[c5][4:v]overlay=0:100[c6]',
  '[c6][5:v]overlay=0:2005[out]',
].join(';');

execFileSync(FF, [
  '-y', '-v', 'error',
  '-i', bgPath,
  '-i', borderSvg,
  '-i', qrPng,
  '-i', framePng,
  '-i', headerSvg,
  '-i', footerSvg,
  '-filter_complex', filterComplex,
  '-map', '[out]',
  '-frames:v', '1',
  cardPng,
]);

await fs.rm(borderSvg, { force: true });

await fs.rm(headerSvg, { force: true });
await fs.rm(footerSvg, { force: true });

if (extraCopy) {
  await fs.copyFile(cardPng, extraCopy);
}

console.log('Generated:');
console.log(' -', path.join(outDir, 'qr.svg'));
console.log(' -', qrPng);
console.log(' -', cardPng);
if (extraCopy) console.log(' -', extraCopy);
console.log('URL:', url);
