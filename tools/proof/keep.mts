// PERSON_AGREED=1 pnpm tsx tools/proof/keep.mts: puts the real pictures from run.mts on the site, as recorded try-ons for visitors without a photo.
// The person in the picture must have agreed to be shown in public, which is more than agreeing to the try-on.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";

const OUT = process.env.PROOF_DIR ?? "proof", TO = process.env.KEEP_OUT;
if (process.env.PERSON_AGREED !== "1") throw new Error("Ask the person first. Set PERSON_AGREED=1 once they have agreed to be shown on a public website.");
const runs = (JSON.parse(readFileSync(`${OUT}/runs.json`, "utf8")) as { garment: string; at: string; ok: boolean; ms?: number; rehearsal: boolean }[]).filter((r) => r.ok);
if (runs.some((r) => r.rehearsal) && !TO) throw new Error("These pictures come from a stand-in. They must not be shown as real try-ons.");
const root = TO ?? ".", kept: Record<string, { seconds: number; date: string; width: number; height: number }> = {};
mkdirSync(`${root}/public/recorded`, { recursive: true }); mkdirSync(`${root}/src/data`, { recursive: true });
for (const r of runs) {
  const { width, height } = await sharp(`${OUT}/${r.garment}.jpg`).metadata();
  // Copied byte for byte, so the label inside the file that marks it as AI-made stays.
  copyFileSync(`${OUT}/${r.garment}.jpg`, `${root}/public/recorded/${r.garment}.jpg`);
  kept[r.garment] = { seconds: Math.round(r.ms! / 100) / 10, date: r.at.slice(0, 10), width: width!, height: height! };
}
writeFileSync(`${root}/src/data/recorded.json`, `${JSON.stringify(kept, null, 2)}\n`);
console.log(Object.keys(kept).join(", ") || "nothing kept");
