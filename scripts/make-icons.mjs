// Generates the PWA / iOS home-screen icons, the favicon and the in-app logo
// from assets/gratefulstreamslogo.png (no dependencies).
// Run: node scripts/make-icons.mjs
import { deflateSync, inflateSync } from "node:zlib";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, "../public/icons");
mkdirSync(outDir, { recursive: true });
const SOURCE = resolve(here, "../assets/gratefulstreamslogo.png");
const BG = [8, 6, 15]; // #08060f, matches the app theme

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
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------- PNG decoder (8-bit, non-interlaced, RGBA/RGB/gray) ----------
function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}
function decodePNG(file) {
  const b = readFileSync(file);
  if (b.readUInt32BE(0) !== 0x89504e47) throw new Error("Not a PNG");
  let off = 8, width = 0, height = 0, depth = 0, colorType = 0, interlace = 0;
  const idat = [];
  while (off < b.length) {
    const len = b.readUInt32BE(off);
    const type = b.subarray(off + 4, off + 8).toString("ascii");
    const data = b.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      depth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    off += 12 + len;
  }
  if (depth !== 8 || interlace !== 0) throw new Error(`Unsupported PNG (depth ${depth}, interlace ${interlace})`);
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[colorType];
  if (!channels) throw new Error(`Unsupported color type ${colorType}`);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const px = Buffer.alloc(width * height * 4);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? line[i - channels] : 0;
      const up = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      if (filter === 1) line[i] = (line[i] + a) & 0xff;
      else if (filter === 2) line[i] = (line[i] + up) & 0xff;
      else if (filter === 3) line[i] = (line[i] + ((a + up) >> 1)) & 0xff;
      else if (filter === 4) line[i] = (line[i] + paeth(a, up, c)) & 0xff;
    }
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (channels === 4) {
        px[i] = line[x * 4]; px[i + 1] = line[x * 4 + 1]; px[i + 2] = line[x * 4 + 2]; px[i + 3] = line[x * 4 + 3];
      } else if (channels === 3) {
        px[i] = line[x * 3]; px[i + 1] = line[x * 3 + 1]; px[i + 2] = line[x * 3 + 2]; px[i + 3] = 255;
      } else if (channels === 2) {
        px[i] = px[i + 1] = px[i + 2] = line[x * 2]; px[i + 3] = line[x * 2 + 1];
      } else {
        px[i] = px[i + 1] = px[i + 2] = line[x]; px[i + 3] = 255;
      }
    }
    prev = line;
  }
  return { width, height, data: px };
}

// ---------- box-filter resize (alpha-weighted) ----------
function resize(src, size) {
  const { width: sw, height: sh, data } = src;
  const out = Buffer.alloc(size * size * 4);
  const scale = sw / size;
  for (let y = 0; y < size; y++) {
    const y0 = Math.floor(y * scale), y1 = Math.max(y0 + 1, Math.floor((y + 1) * scale));
    for (let x = 0; x < size; x++) {
      const x0 = Math.floor(x * scale), x1 = Math.max(x0 + 1, Math.floor((x + 1) * scale));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let yy = y0; yy < y1 && yy < sh; yy++) {
        for (let xx = x0; xx < x1 && xx < sw; xx++) {
          const i = (yy * sw + xx) * 4;
          const A = data[i + 3] / 255;
          r += data[i] * A; g += data[i + 1] * A; b += data[i + 2] * A; a += A; n++;
        }
      }
      const o = (y * size + x) * 4;
      out[o] = a ? Math.round(r / a) : 0;
      out[o + 1] = a ? Math.round(g / a) : 0;
      out[o + 2] = a ? Math.round(b / a) : 0;
      out[o + 3] = Math.round((a / n) * 255);
    }
  }
  return { width: size, height: size, data: out };
}

// Composite the logo centred on an opaque square canvas.
// `fill` = fraction of the icon the logo spans.
function compose(src, size, fill, bg = BG) {
  const logo = resize(src, Math.round(size * fill));
  const out = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    out[i * 4] = bg[0]; out[i * 4 + 1] = bg[1]; out[i * 4 + 2] = bg[2]; out[i * 4 + 3] = 255;
  }
  const off = Math.floor((size - logo.width) / 2);
  for (let y = 0; y < logo.height; y++) {
    for (let x = 0; x < logo.width; x++) {
      const si = (y * logo.width + x) * 4;
      const di = ((y + off) * size + (x + off)) * 4;
      const A = logo.data[si + 3] / 255;
      out[di] = Math.round(logo.data[si] * A + out[di] * (1 - A));
      out[di + 1] = Math.round(logo.data[si + 1] * A + out[di + 1] * (1 - A));
      out[di + 2] = Math.round(logo.data[si + 2] * A + out[di + 2] * (1 - A));
      out[di + 3] = 255;
    }
  }
  return out;
}

// ---------- generate ----------
const src = decodePNG(SOURCE);
console.log(`source: ${src.width}x${src.height}`);
const write = (name, png) => {
  writeFileSync(resolve(outDir, name), png);
  console.log(`wrote ${name} (${png.length} bytes)`);
};

// iOS applies its own rounded-rect mask, so keep a little breathing room.
write("icon-180.png", encodePNG(180, 180, compose(src, 180, 0.86)));
// Any-purpose + maskable share this file; keep inside the 80% safe zone.
write("icon-192.png", encodePNG(192, 192, compose(src, 192, 0.78)));
write("icon-512.png", encodePNG(512, 512, compose(src, 512, 0.78)));
// In-app header/footer mark, kept transparent so it sits on the glass panels.
write("logo.png", encodePNG(192, 192, resize(src, 192).data));

// Favicon: transparent corners so it works on light and dark tab bars.
const fav = resize(src, 64);
write("favicon-64.png", encodePNG(64, 64, fav.data));

// SVG favicon that embeds a compact raster of the logo.
const embedded = encodePNG(96, 96, resize(src, 96).data);
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <image width="512" height="512" href="data:image/png;base64,${embedded.toString("base64")}"/>
</svg>`;
writeFileSync(resolve(outDir, "icon.svg"), svg);
console.log(`wrote icon.svg (${Buffer.byteLength(svg)} bytes)`);
