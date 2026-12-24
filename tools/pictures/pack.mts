// pnpm tsx tools/pictures/pack.mts <shots dir>: turns the shots from shoot.mjs into the site's pictures.
import { mkdirSync, readdirSync } from "node:fs";
import sharp from "sharp";

const from = process.argv[2];
mkdirSync("public/site", { recursive: true });
for (const f of readdirSync(from).filter((x) => x.endsWith(".png"))) {
  const [kind, ...rest] = f.slice(0, -4).split("-"), id = rest.join("-"), shot = `${from}/${f}`;
  if (kind === "product") {
    const W = 1024, H = 1280, cut = await sharp(shot).trim({ background: "#00000000", threshold: 4 }).resize({ width: Math.round(W * 0.8), height: Math.round(H * 0.84), fit: "inside" }).png().toBuffer();
    // A pale wall, a little lighter where the lamp falls.
    const wall = Buffer.from(`<svg width="${W}" height="${H}"><defs><radialGradient id="g" cx="38%" cy="30%" r="95%"><stop offset="0" stop-color="#fbfcfd"/><stop offset="1" stop-color="#dfe6ec"/></radialGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`);
    await sharp(wall).composite([{ input: cut }]).jpeg({ quality: 90 }).toFile(`public/products/${id}.jpg`);
  } else if (kind === "move") await sharp(shot).webp({ quality: 84, alphaQuality: 90 }).toFile(`public/site/move-${id}.webp`);
  else await sharp(shot).webp({ quality: 80, alphaQuality: 90 }).toFile(`public/site/${kind}-${id}.webp`);
}
