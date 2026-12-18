// Generates the PWA / iOS home-screen icons as PNGs (no dependencies)
// plus the matching SVG favicon. Run: node scripts/make-icons.mjs
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, "../public/icons");
mkdirSync(outDir, { recursive: true });

// ---------- PNG encoder ----------
const crcTable = (() => {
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
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}
function encodePNG(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy ? rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride) : raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------- vector helpers (all coordinates in 0..1, y down) ----------
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

// Lightning bolt polygon
const BOLT = [
  [0.60, 0.065],
  [0.225, 0.56],
  [0.445, 0.56],
  [0.335, 0.935],
  [0.785, 0.425],
  [0.555, 0.425],
  [0.735, 0.065],
];
function inPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function distSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}
function distPolyEdge(x, y, poly) {
  let d = 9;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) d = Math.min(d, distSeg(x, y, poly[j][0], poly[j][1], poly[i][0], poly[i][1]));
  return d;
}

// deterministic stars
let seed = 1977;
function rnd() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
}
const STARS = Array.from({ length: 90 }, () => ({ x: rnd(), y: rnd(), r: 0.0012 + rnd() * 0.0042, a: 0.25 + rnd() * 0.7, p: rnd() * 6.28 }));
const DUST = Array.from({ length: 26 }, () => ({ x: rnd(), y: rnd(), r: 0.012 + rnd() * 0.03, a: 0.04 + rnd() * 0.07 }));

// colour of the artwork at a point (without antialiasing)
const C_TOP = hex("#2a1160");
const C_MID = hex("#120a2c");
const C_BOT = hex("#060410");
const C_GOLD_HI = hex("#fff1bd");
const C_GOLD = hex("#f5bf55");
const C_GOLD_LO = hex("#e08a22");
const C_RING = hex("#f2b64b");

function shade(x, y) {
  // background: diagonal gradient + soft radial glow behind the bolt
  let col = mix3(C_TOP, C_MID, smooth(0.0, 0.55, y * 0.65 + x * 0.35));
  col = mix3(col, C_BOT, smooth(0.45, 1.0, y));
  const vign = smooth(0.95, 0.25, Math.hypot(x - 0.5, y - 0.5));
  col = mix3(col, C_BOT, (1 - vign) * 0.55);

  // nebulae / aurora blobs
  const b1 = Math.exp(-(((x - 0.18) ** 2) / 0.06 + ((y - 0.2) ** 2) / 0.05));
  col = mix3(col, hex("#ff3d8d"), b1 * 0.34);
  const b2 = Math.exp(-(((x - 0.86) ** 2) / 0.07 + ((y - 0.74) ** 2) / 0.07));
  col = mix3(col, hex("#2fd6ff"), b2 * 0.3);
  const b3 = Math.exp(-(((x - 0.5) ** 2) / 0.16 + ((y - 0.5) ** 2) / 0.18));
  col = mix3(col, hex("#7a3cff"), b3 * 0.22);

  // stars & dust
  for (const s of STARS) {
    const d = Math.hypot(x - s.x, y - s.y);
    if (d < s.r * 2.4) {
      const k = (1 - smooth(s.r * 0.4, s.r * 2.4, d)) * s.a;
      col = mix3(col, hex("#fff6dc"), k);
    }
  }
  for (const d of DUST) {
    const dd = Math.hypot(x - d.x, y - d.y);
    if (dd < d.r) col = mix3(col, hex("#ffe9c0"), (1 - smooth(d.r * 0.2, d.r, dd)) * d.a);
  }

  // halo ring
  const rr = Math.hypot(x - 0.5, y - 0.5);
  const ringD = Math.abs(rr - 0.375);
  const ringW = 0.014;
  if (ringD < ringW + 0.006) {
    const ang = Math.atan2(y - 0.5, x - 0.5);
    const shimmer = 0.55 + 0.45 * Math.cos(ang * 2 + 0.9);
    const inside = 1 - smooth(ringW - 0.004, ringW + 0.006, ringD);
    col = mix3(col, C_RING, inside * (0.35 + 0.5 * shimmer));
    if (ringD < ringW * 0.35) col = mix3(col, C_GOLD_HI, inside * 0.5 * shimmer);
  }
  const ring2 = Math.abs(rr - 0.425);
  if (ring2 < 0.004) col = mix3(col, C_RING, (1 - smooth(0.001, 0.004, ring2)) * 0.35);

  // bolt: soft glow first
  const dBolt = distPolyEdge(x, y, BOLT);
  const inBolt = inPoly(x, y, BOLT);
  const glow = Math.exp(-dBolt * 16) * (inBolt ? 0 : 0.55);
  if (glow > 0.01) col = mix3(col, C_GOLD, glow * 0.42);

  if (inBolt) {
    const t = clamp((y - 0.06) / 0.88);
    let g = mix3(C_GOLD_HI, C_GOLD, smooth(0.0, 0.5, t));
    g = mix3(g, C_GOLD_LO, smooth(0.55, 1.0, t));
    // subtle diagonal sheen
    const sheen = 0.5 + 0.5 * Math.sin((x * 0.8 + y * 0.6) * 22);
    g = mix3(g, C_GOLD_HI, sheen * 0.12);
    // crisp bevel highlight near top-left edges
    const edge = smooth(0.0, 0.006, dBolt);
    g = mix3(C_GOLD_HI, g, 0.35 + 0.65 * edge);
    col = g;
  }
  return col;
}

function render(size, { rounded = false, safeScale = 1 } = {}) {
  const SS = 4; // supersampling per axis
  const buf = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const ux = (px + (sx + 0.5) / SS) / size;
          const uy = (py + (sy + 0.5) / SS) / size;
          // optional mascot-style safe inset (not used for full-bleed iOS icons)
          const x = (ux - 0.5) / safeScale + 0.5;
          const y = (uy - 0.5) / safeScale + 0.5;
          let alpha = 1;
          if (rounded) {
            const qx = Math.abs(ux - 0.5) - 0.5 + 0.22, qy = Math.abs(uy - 0.5) - 0.5 + 0.22;
            const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - 0.22;
            alpha = 1 - smooth(-0.004, 0.004, d);
          }
          if (alpha <= 0) continue;
          const c = x < 0 || y < 0 || x > 1 || y > 1 ? [6, 4, 16] : shade(x, y);
          r += c[0] * alpha;
          g += c[1] * alpha;
          b += c[2] * alpha;
          a += alpha;
        }
      }
      const n = SS * SS;
      const i = (py * size + px) * 4;
      const A = a / n;
      buf[i] = Math.round(r / (a || 1));
      buf[i + 1] = Math.round(g / (a || 1));
      buf[i + 2] = Math.round(b / (a || 1));
      buf[i + 3] = Math.round(A * 255);
    }
  }
  return encodePNG(size, size, buf);
}

// Full-bleed opaque icons (iOS applies its own mask; Android uses maskable too)
for (const size of [180, 192, 512]) {
  const png = render(size);
  writeFileSync(resolve(outDir, `icon-${size}.png`), png);
  console.log(`wrote icon-${size}.png (${png.length} bytes)`);
}
// favicon (transparent rounded)
const fav = render(64, { rounded: true });
writeFileSync(resolve(outDir, "favicon-64.png"), fav);
console.log(`wrote favicon-64.png (${fav.length} bytes)`);

// ---------- SVG favicon ----------
const boltPath = BOLT.map(([x, y], i) => `${i ? "L" : "M"}${(x * 512).toFixed(1)} ${(y * 512).toFixed(1)}`).join(" ") + " Z";
const starsSvg = STARS.slice(0, 38)
  .map((s) => `<circle cx="${(s.x * 512).toFixed(1)}" cy="${(s.y * 512).toFixed(1)}" r="${(s.r * 512 * 1.4).toFixed(1)}" fill="#fff6dc" opacity="${(s.a * 0.9).toFixed(2)}"/>`)
  .join("");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0.4" y2="1">
      <stop offset="0" stop-color="#2a1160"/><stop offset="0.55" stop-color="#120a2c"/><stop offset="1" stop-color="#060410"/>
    </linearGradient>
    <radialGradient id="neb1" cx="0.2" cy="0.2" r="0.45"><stop offset="0" stop-color="#ff3d8d" stop-opacity="0.5"/><stop offset="1" stop-color="#ff3d8d" stop-opacity="0"/></radialGradient>
    <radialGradient id="neb2" cx="0.85" cy="0.78" r="0.45"><stop offset="0" stop-color="#2fd6ff" stop-opacity="0.45"/><stop offset="1" stop-color="#2fd6ff" stop-opacity="0"/></radialGradient>
    <radialGradient id="core" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#7a3cff" stop-opacity="0.45"/><stop offset="1" stop-color="#7a3cff" stop-opacity="0"/></radialGradient>
    <linearGradient id="gold" x1="0.3" y1="0" x2="0.6" y2="1">
      <stop offset="0" stop-color="#fff1bd"/><stop offset="0.5" stop-color="#f5bf55"/><stop offset="1" stop-color="#e08a22"/>
    </linearGradient>
    <filter id="glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="14"/></filter>
    <clipPath id="r"><rect width="512" height="512" rx="112"/></clipPath>
  </defs>
  <g clip-path="url(#r)">
    <rect width="512" height="512" fill="url(#bg)"/>
    <rect width="512" height="512" fill="url(#neb1)"/>
    <rect width="512" height="512" fill="url(#neb2)"/>
    <rect width="512" height="512" fill="url(#core)"/>
    ${starsSvg}
    <circle cx="256" cy="256" r="192" fill="none" stroke="#f2b64b" stroke-width="7" opacity="0.65"/>
    <circle cx="256" cy="256" r="218" fill="none" stroke="#f2b64b" stroke-width="2" opacity="0.35"/>
    <path d="${boltPath}" fill="#f5bf55" opacity="0.65" filter="url(#glow)"/>
    <path d="${boltPath}" fill="url(#gold)" stroke="#fff1bd" stroke-width="2" stroke-linejoin="round"/>
  </g>
</svg>`;
writeFileSync(resolve(outDir, "icon.svg"), svg);
console.log("wrote icon.svg");
