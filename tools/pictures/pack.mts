// pnpm tsx tools/pictures/pack.mts <shots dir>: turns the shots from shoot.mjs into the site's pictures.
import { mkdirSync, readdirSync } from "node:fs";
import sharp from "sharp";

const from = process.argv[2];
mkdirSync("public/site", { recursive: true });
for (const f of readdirSync(from).filter((x) => x.endsWith(".png"))) {
  const [kind, ...rest] = f.slice(0, -4).split("-"), id = rest.join("-"), shot = `${from}/${f}`;
  // Product pictures come finished from tools/blender/flat_lay.py.
  if (kind === "product") await sharp(shot).jpeg({ quality: 90, mozjpeg: true }).toFile(`public/photos/${id}.jpg`);
  else if (kind === "move") await sharp(shot).webp({ quality: 84, alphaQuality: 90 }).toFile(`public/site/move-${id}.webp`);
  else await sharp(shot).webp({ quality: 80, alphaQuality: 90 }).toFile(`public/site/${kind}-${id}.webp`);
}
