// pnpm tsx tools/wear/pictures.mts <raw dir from build_wear.py> [ids]: cuts, colours and packs the pictures for public/wear.
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import sharp from "sharp";

interface Raw { id: string; box: [number, number, number, number]; maps: Partial<Record<"diffuse" | "normal" | "ao" | "bump", string>> }
type Rgb = [number, number, number];
/** Gives the finished colour, 0 to 1, from the picture's colour and its light-and-dark after the broad shading is taken out. */
type Dye = (c: Rgb, grain: number) => Rgb;

const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as Rgb;
const luma = ([r, g, b]: Rgb) => 0.3 * r + 0.59 * g + 0.11 * b;
const step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const plain = (h: string, depth = 1): Dye => (_, g) => hex(h).map((c) => c * (1 + (g - 1) * depth)) as Rgb;

/** These packs print a logo or a pattern on the cloth. Only their shading is used. */
const BLANK = new Set(["tee-f", "tee-m", "dress-f"]);

const DYES: Record<string, Dye> = {
  // Photographed denim. A little deeper than the photo, so the figure reads against a pale studio.
  "jean-f": (c) => { const l = luma(c); return mix(c, [l * 0.9, l * 1.0, l * 1.14], 0.45).map((v) => v ** 1.12 * 0.92) as Rgb; },
  // The same denim, overdyed black. The stitching stays a shade lighter.
  "slim-jean-f": (c) => { const l = luma(c); return mix(hex("#0e1116"), hex("#4a5160"), step(0.12, 0.95, l)); },
  // The pack's dark shirt with red stripes becomes a pale blue one with white stripes and pearl buttons.
  "shirt-f": (c) => { const red = Math.max(0, c[0] - (c[1] + c[2]) / 2), l = luma(c); return mix(hex("#86aee0"), hex("#fbfbfd"), Math.max(step(0.05, 0.3, red), step(0.35, 0.7, l))); },
  "tee-f": plain("#f2f0ea"),
  "dress-f": plain("#0f5a48"),
  "trouser-m": plain("#474b55", 0.9),
  "shirt-m": plain("#e3d6bb", 0.85),
  "tee-m": plain("#1f3152"),
};

const [raw, only] = [process.argv[2], process.argv[3]?.split(",")], out = "public/wear", MAX = 2048;
mkdirSync(out, { recursive: true });
for (const f of readdirSync(raw).filter((x) => x.endsWith(".json"))) {
  const { id, box, maps }: Raw = JSON.parse(readFileSync(`${raw}/${f}`, "utf8"));
  if (only && !only.includes(id)) continue;
  const source = maps.diffuse ?? maps.normal!, { width: W = 0, height: H = 0 } = await sharp(source).metadata();
  const shape = (box[2] - box[0]) * W / ((box[3] - box[1]) * H), wide = Math.min(MAX, Math.round((box[2] - box[0]) * W * 1.0)), w = shape > 1 ? wide : Math.round(Math.min(MAX, (box[3] - box[1]) * H) * shape), h = Math.round(w / shape);
  const cut = async (path: string, channels: 1 | 3, blur = 0) => {
    const m = await sharp(path).metadata(), mw = m.width!, mh = m.height!;
    let s = sharp(path).flatten({ background: channels === 3 ? "#8080ff" : "#fff" }).extract({ left: Math.floor(box[0] * mw), top: Math.floor((1 - box[3]) * mh), width: Math.floor((box[2] - box[0]) * mw), height: Math.floor((box[3] - box[1]) * mh) }).resize(w, h, { fit: "fill" });
    if (blur) s = sharp(await s.png().toBuffer()).blur(blur);
    return (channels === 1 ? s.greyscale() : s).removeAlpha().raw().toBuffer();
  };
  const photo = await cut(source === maps.normal ? maps.normal! : source, 3), soft = await cut(source, 1, 24), shade = maps.ao ? await cut(maps.ao, 1) : null;
  const dye = DYES[id], paint = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const c: Rgb = [photo[i * 3] / 255, photo[i * 3 + 1] / 255, photo[i * 3 + 2] / 255];
    const grain = maps.diffuse && !BLANK.has(id) ? Math.min(1.25, Math.max(0.72, luma(c) / Math.max(0.05, soft[i] / 255))) : 1;
    const done = dye(c, grain), dark = shade ? 0.45 + 0.55 * (shade[i] / 255) : 1;
    for (let k = 0; k < 3; k++) paint[i * 3 + k] = Math.round(255 * Math.min(1, done[k] * dark));
  }
  const color = await sharp(paint, { raw: { width: w, height: h, channels: 3 } }).webp({ quality: 82 }).toFile(`${out}/${id}-color.webp`);
  let relief = 0;
  if (maps.normal) relief = (await sharp(await cut(maps.normal, 3), { raw: { width: w, height: h, channels: 3 } }).webp({ quality: 88 }).toFile(`${out}/${id}-relief.webp`)).size;
  console.log(id, `${w}x${h}`, "colour", color.size >> 10, "KB, relief", relief >> 10, "KB");
}
