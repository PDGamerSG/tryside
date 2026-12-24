// pnpm tsx tools/lab/drape.mts <out dir> [ids]: writes one standing frame per garment for product renders.
import { readFileSync, writeFileSync } from "node:fs";
import { readSkeleton } from "@/body/glb";
import { DEFAULT_BODY } from "@/lab/defaults";
import { runJob } from "@/lab/run";
import { POSITION_UNIT } from "@/lab/protocol";
import { GARMENTS, templatePath } from "@/lib/catalog";

const root = `${process.cwd()}/public/`;
const json = (p: string) => JSON.parse(readFileSync(root + p, "utf8"));
const only = process.argv[3]?.split(",");
for (const g of GARMENTS.filter((x) => !only || only.includes(x.id))) {
  const sex = g.sex as "f" | "m", b = readFileSync(`${root}models/${sex}.glb`);
  const template = json(templatePath(g, sex).slice(1));
  const assets = { collider: json(`models/${sex}.collider.json`), skeleton: readSkeleton(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer), template };
  const size = g.sizes[Math.min(3, g.sizes.length - 2)];
  const r = runJob({ body: DEFAULT_BODY[sex], kind: g.kind, fabricId: g.fabricId, size, move: "reach" }, assets);
  const frame = 2, n = r.vertices * 3;
  writeFileSync(`${process.argv[2]}/${g.id}.json`, JSON.stringify({
    id: g.id, kind: g.kind, fabricId: g.fabricId, positions: Array.from(r.positions.subarray(frame * n, (frame + 1) * n), (x) => x * POSITION_UNIT),
    triangles: template.triangles, uvs: template.uvs, bind: template.positions,
  }));
  console.log(g.id, size.label, "ok");
}
