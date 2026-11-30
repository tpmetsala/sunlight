// tools/make-icons.js — generate the SunLight PWA icons (no dependencies).
//
// Draws a sun glyph (disc + 8 rays) into a raw RGBA buffer and encodes valid
// PNGs by hand (IHDR / IDAT / IEND with CRC32). Run from the repo root:
//
//   node tools/make-icons.js
//
// Outputs: icons/icon-192.png, icons/icon-512.png, icons/icon-maskable-512.png
// The maskable variant fills the whole canvas and keeps the glyph inside the
// inner ~60% safe zone so Android launcher masks never clip it.

"use strict";

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

// ---------- PNG encoding ----------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const t = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}

function encodePNG(width, height, rgba) {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter type 0 (None)
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type: RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------- drawing ----------

// Coverage (0..1) of the sun glyph at a point.
function glyphCoverage(dx, dy, R, rayIn, rayOut, rayHalf) {
  const dist = Math.hypot(dx, dy);
  if (dist <= R) return 1;
  if (dist < rayIn || dist > rayOut) return 0;
  // angular distance to the nearest of 8 ray axes (every 45 degrees)
  const step = Math.PI / 4;
  const ang = Math.atan2(dy, dx);
  const m = ((ang % step) + step) % step;          // 0..step from the axis at k*step
  const dAng = Math.min(m, step - m);              // 0..step/2 from nearest axis
  return dist * Math.sin(dAng) <= rayHalf ? 1 : 0;
}

// Coverage of a square with rounded corners (radius 0 = full square).
function bgCoverage(x, y, size, radius) {
  if (radius <= 0) return 1;
  const half = size / 2;
  const qx = Math.abs(x - half) - (half - radius);
  const qy = Math.abs(y - half) - (half - radius);
  if (qx <= 0 || qy <= 0) return 1;
  return Math.hypot(qx, qy) <= radius ? 1 : 0;
}

function render(size, { bgColor, glyphColor, radius, glyphScale }) {
  const img = Buffer.alloc(size * size * 4);
  const c = size / 2;
  const R = size * glyphScale * 0.3;          // sun disc radius
  const rayIn = R * 1.35, rayOut = R * 1.95, rayHalf = R * 0.36;
  const ss = 4;                               // supersampling for antialiasing

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let g = 0, b = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const x = px + (sx + 0.5) / ss, y = py + (sy + 0.5) / ss;
          g += glyphCoverage(x - c, y - c, R, rayIn, rayOut, rayHalf);
          b += bgCoverage(x, y, size, radius);
        }
      }
      g /= ss * ss; b /= ss * ss;
      // composite: glyph over background over transparent
      const a = g + b * (1 - g);
      const i = (py * size + px) * 4;
      if (a === 0) { img[i + 3] = 0; continue; }
      for (let ch = 0; ch < 3; ch++) {
        img[i + ch] = Math.round((glyphColor[ch] * g + bgColor[ch] * b * (1 - g)) / a);
      }
      img[i + 3] = Math.round(a * 255);
    }
  }
  return img;
}

// ---------- main ----------

const outDir = path.join(__dirname, "..", "icons");
fs.mkdirSync(outDir, { recursive: true });

const AMBER = [0xc7, 0x7b, 0x1f];   // app accent color
const CREAM = [0xf4, 0xf1, 0xea];   // app light background
const WARM_WHITE = [0xfd, 0xf8, 0xef];

const jobs = [
  // Regular icons: warm-white rounded square, amber sun.
  ["icon-192.png", 192, { bgColor: WARM_WHITE, glyphColor: AMBER, radius: 192 * 0.16, glyphScale: 0.78 }],
  ["icon-512.png", 512, { bgColor: WARM_WHITE, glyphColor: AMBER, radius: 512 * 0.16, glyphScale: 0.78 }],
  // Maskable: full-bleed amber, cream sun at safe-zone size.
  ["icon-maskable-512.png", 512, { bgColor: AMBER, glyphColor: CREAM, radius: 0, glyphScale: 0.58 }],
];

for (const [file, size, opts] of jobs) {
  const png = encodePNG(size, size, render(size, opts));
  fs.writeFileSync(path.join(outDir, file), png);
  console.log("wrote icons/" + file, `(${png.length} bytes)`);
}
