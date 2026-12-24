// pnpm tsx tools/lab/run.mts <garment id> <moves> <sizes>: prints strain for real garments and sizes.
import { readFileSync } from "node:fs";
import { readSkeleton } from "@/body/glb";
import { runJob } from "@/lab/run";
import { getGarment, templatePath } from "@/lib/catalog";
const root = process.cwd() + "/public/";
const json = (p: string) => JSON.parse(readFileSync(root + p, "utf8"));
const [id, moves, sizes] = [process.argv[2], (process.argv[3] ?? "sit").split(","), process.argv[4]?.split(",")];
const g = getGarment(id)!, sex = g.sex as "f" | "m";
const b = readFileSync(root + `models/${sex}.glb`);
const assets = { collider: json(`models/${sex}.collider.json`), skeleton: readSkeleton(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer), template: json(templatePath(g, sex).slice(1)) };
const body = sex === "f" ? { sex, heightCm: 165, girths: { bust: 92, waist: 74, hip: 100 } } : { sex, heightCm: 176, girths: { bust: 100, waist: 86, hip: 100 } };
for (const move of moves) for (const size of g.sizes.filter((s) => !sizes || sizes.includes(s.label))) {
  const r = runJob({ body, kind: g.kind, fabricId: g.fabricId, size, move: move as never }, assets);
  console.log(id, move, size.label.padEnd(2), r.summary.zones.map((z) => `${z.zone} ${(z.peak * 100).toFixed(1)}%@${z.frame}`).join("  "), "ride", r.summary.rideUpCm.toFixed(1), "prop", r.propY?.toFixed(2), Math.round(r.ms) + "ms");
}
