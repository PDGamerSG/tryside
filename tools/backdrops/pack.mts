// pnpm tsx tools/backdrops/pack.mts <in.hdr> <out folder> <name>
// Packs a Poly Haven .hdr into two WebP pictures and a small JSON file (a gain map), about a twentieth of the size.
// The browser multiplies the ordinary picture by the gain picture to get the full brightness range back.
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { FloatType } from "three";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";

const [input, folder, name] = process.argv.slice(2);
if (!input || !folder || !name) throw new Error("Usage: pack.mts <in.hdr> <out folder> <name>");

const file = readFileSync(input);
const { data, width = 0, height = 0 } = new HDRLoader().setDataType(FloatType).parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
const hdr = data as Float32Array, count = width * height;

const OFFSET = 1 / 64;
const toSrgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const boost = (h: number, s: number) => Math.log2((h + OFFSET) / (s + OFFSET));

// The ordinary picture squeezes every brightness below 1. The gain picture stores how many stops to add back.
const base = Buffer.alloc(count * 3), gain = Buffer.alloc(count * 3);
let top = 0;
for (let i = 0; i < count * 4; i++) if (i % 4 < 3) top = Math.max(top, boost(hdr[i], hdr[i] / (1 + hdr[i])));
for (let i = 0; i < count; i++) for (let c = 0; c < 3; c++) {
  const h = hdr[i * 4 + c], s = h / (1 + h);
  base[i * 3 + c] = Math.round(toSrgb(s) * 255);
  gain[i * 3 + c] = Math.round((boost(h, s) / top) * 255);
}

const raw = { raw: { width, height, channels: 3 as const } };
const webp = { quality: 92, smartSubsample: true, effort: 6 };
const pictures = await Promise.all([base, gain].map((b) => sharp(b, raw).webp(webp).toBuffer()));
const three = (v: number) => [v, v, v];
mkdirSync(folder, { recursive: true });
const out = [`${folder}/${name}.webp`, `${folder}/${name}-gain.webp`, `${folder}/${name}.json`];
writeFileSync(out[0], pictures[0]);
writeFileSync(out[1], pictures[1]);
writeFileSync(out[2], JSON.stringify({ gamma: three(1), gainMapMin: three(0), gainMapMax: three(top), offsetSdr: three(OFFSET), offsetHdr: three(OFFSET), hdrCapacityMin: 0, hdrCapacityMax: top }));

// Unpack again and compare the light it gives, so a bad setting is seen here and not on the page.
const [b, g] = await Promise.all(pictures.map((p) => sharp(p).removeAlpha().raw().toBuffer()));
const was = [0, 0, 0], now = [0, 0, 0];
let off = 0;
for (let y = 0; y < height; y++) {
  const area = Math.sin(((y + 0.5) / height) * Math.PI);
  for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) {
    const i = y * width + x, h = hdr[i * 4 + c];
    const v = (toLinear(b[i * 3 + c] / 255) + OFFSET) * 2 ** ((g[i * 3 + c] / 255) * top) - OFFSET;
    was[c] += h * area; now[c] += v * area; off += Math.abs(v - h) * area;
  }
}
const kb = (p: string) => Math.round(statSync(p).size / 1024);
console.log(`${name}: ${kb(input)} KB to ${out.reduce((n, p) => n + kb(p), 0)} KB, ${width}x${height}, brightest ${(2 ** top).toFixed(0)},`,
  `light by colour ${now.map((v, c) => `${((v / was[c] - 1) * 100).toFixed(2)}%`).join(" ")}, mean pixel error ${((off / (was[0] + was[1] + was[2])) * 100).toFixed(1)}%`);
