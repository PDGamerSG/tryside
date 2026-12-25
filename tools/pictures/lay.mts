// pnpm tsx tools/pictures/lay.mts <dir>: writes every catalogue garment as plain points and faces for tools/blender/flat_lay.py.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { BufferAttribute, BufferGeometry } from "three";
import { calmNormals, follow, HAS_COLOR, HAS_RELIEF, readWear, wearId } from "@/cloth/wear";
import type { GarmentTemplate } from "@/contracts";
import { GARMENTS, templatePath } from "@/lib/catalog";

const out = process.argv[2];
mkdirSync(out, { recursive: true });
for (const g of GARMENTS) {
  const sex = g.sex === "m" ? "m" : "f", id = wearId(g, sex);
  const t = JSON.parse(readFileSync(`public${templatePath(g, sex)}`, "utf8")) as GarmentTemplate;
  const file = readFileSync(`public/wear/${id}.bin`), wear = readWear(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer, t.triangles);
  const sheet = new BufferGeometry(), p = Float32Array.from(t.positions);
  sheet.setIndex(Array.from(t.triangles)); sheet.setAttribute("position", new BufferAttribute(p, 3)); sheet.computeVertexNormals();
  const n = sheet.getAttribute("normal").array as Float32Array, points = new Float32Array(wear.on.length);
  calmNormals(t.edges, n, new Float32Array(n.length));
  follow(wear, p, n, points);
  const pic = (part: string, has: Set<string>) => (has.has(id) ? `${process.cwd()}/public/wear/${id}-${part}.webp` : null);
  writeFileSync(`${out}/${g.id}.json`, JSON.stringify({ id: g.id, wear: id, kind: g.kind, sex, slim: !!g.cut, fabric: g.fabricId, tint: g.color, color: pic("color", HAS_COLOR), relief: pic("relief", HAS_RELIEF), points: Array.from(points, (x) => +x.toFixed(5)), at: Array.from(wear.at), uv: Array.from(wear.uv, (x) => +x.toFixed(5)), index: Array.from(wear.index) }));
  console.log(g.id, points.length / 3);
}
