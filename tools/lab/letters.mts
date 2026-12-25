// pnpm tsx tools/lab/letters.mts: for everyone who buys by letter, how often does each sample garment keep the letter they usually wear?
import { readFileSync } from "node:fs";
import { MOVES } from "@/contracts";
import type { Collider } from "@/body/shape";
import { getFabric } from "@/fit/fabrics";
import { buildReport, rateSize } from "@/fit/rate";
import { DEFAULT_BODY, USUAL, usualBody } from "@/lab/defaults";
import { personFiles } from "@/lab/files";
import { measure, readSkeleton } from "@/lab/run";
import { GARMENTS } from "@/lib/catalog";

const file = (path: string) => readFileSync(`public${path.split("?")[0]}`);
const bodies = Object.fromEntries((["f", "m"] as const).map((sex) => { const f = personFiles(sex), rig = file(f.rig); return [sex, { collider: JSON.parse(file(f.collider).toString()) as Collider, skeleton: readSkeleton(rig.buffer.slice(rig.byteOffset, rig.byteOffset + rig.byteLength) as ArrayBuffer) }]; }));
const count = { kept: 0, up: 0, down: 0, none: 0 };
for (const g of GARMENTS) {
  const sex = g.sex === "m" ? "m" : "f", labels = g.sizes.map((s) => s.label), line: string[] = [];
  for (const [usual, chest] of USUAL[sex]) {
    const body = usualBody(sex, chest, DEFAULT_BODY[sex].heightCm), runs = measure({ body, kind: g.kind, sizes: g.sizes }, bodies[sex]).map((r) => ({ ...r, rideUpCm: 0 }));
    const { recommended: best, reasons } = buildReport(g, body, getFabric(g.fabricId)!, runs, usual);
    if (labels.includes(usual)) count[!best ? "none" : best === usual ? "kept" : labels.indexOf(best) > labels.indexOf(usual) ? "up" : "down"]++;
    line.push(`${usual}:${best ?? `none (${reasons[1]?.split(" ")[0]})`}`);
  }
  const body = DEFAULT_BODY[sex], runs = measure({ body, kind: g.kind, sizes: g.sizes }, bodies[sex]).map((r) => ({ ...r, rideUpCm: 0 }));
  const grid = g.sizes.map((s) => { const { moves } = rateSize(g, s, body, getFabric(g.fabricId)!, runs); return `${s.label} ${MOVES.map((m) => { const x = moves.find((y) => y.move === m)!; return `${x.verdict[0]}${(x.peakStrain * 100).toFixed(0)}`; }).join(" ")}`; });
  console.log(`${g.id.padEnd(15)} ${line.join(" ")}\n   sample body, walk sit reach bend climb: ${grid.join(" | ")}  => ${buildReport(g, body, getFabric(g.fabricId)!, runs).recommended}`);
}
console.log(count);
