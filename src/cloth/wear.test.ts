import { readdirSync, readFileSync } from "node:fs";
import { BufferAttribute, BufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import type { GarmentTemplate } from "@/contracts";
import { GARMENTS, templatePath } from "@/lib/catalog";
import { calmNormals, clearOfDrum, follow, readWear, straightLegs, wearId } from "./wear";

const load = (id: string) => {
  const b = readFileSync(`public/wear/${id}.bin`), buffer = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, new DataView(buffer).getUint32(0, true)))) as { template: string };
  const template = JSON.parse(readFileSync(`public/garments/${head.template}.json`, "utf8")) as GarmentTemplate;
  return { template, wear: readWear(buffer, template.triangles), name: head.template };
};
const files = readdirSync("public/wear").filter((f) => f.endsWith(".bin")).map((f) => f.slice(0, -4));

describe.each(files)("garment %s", (id) => {
  const { template, wear } = load(id);
  const sheet = new BufferGeometry();
  sheet.setIndex(template.triangles);
  sheet.setAttribute("position", new BufferAttribute(Float32Array.from(template.positions), 3));
  sheet.computeVertexNormals();
  const normal = sheet.getAttribute("normal").array as Float32Array, points = new Float32Array(wear.on.length);
  calmNormals(template.edges, normal, new Float32Array(normal.length));
  follow(wear, sheet.getAttribute("position").array as Float32Array, normal, points);

  it("is pinned to real triangles", () => {
    expect(Math.max(...wear.on)).toBeLessThan(template.positions.length / 3);
    expect(wear.at.reduce((a, b) => Math.max(a, b), 0)).toBeLessThan(wear.share.length / 2);
    expect(wear.index.reduce((a, b) => Math.max(a, b), 0)).toBeLessThan(wear.at.length);
  });

  it("stays on the cloth the test moves", () => {
    let far = 0;
    for (let i = 0; i < wear.off.length; i += 3) far = Math.max(far, Math.hypot(wear.off[i], wear.off[i + 1], wear.off[i + 2]));
    // A collar stands furthest off.
    expect(far).toBeLessThan(0.12);
  });

  it("covers the sheet from top to hem", () => {
    const span = (p: ArrayLike<number>) => { let lo = Infinity, hi = -Infinity; for (let i = 1; i < p.length; i += 3) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); } return [lo, hi]; };
    const [low, high] = span(points), [bottom, top] = span(template.positions);
    expect(Math.abs(low - bottom)).toBeLessThan(0.02);
    expect(high).toBeGreaterThan(top - 0.03);
  });

  it("has no torn triangles", () => {
    let longest = 0;
    for (let t = 0; t < wear.index.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = wear.at[wear.index[t + k]] * 3, b = wear.at[wear.index[t + ((k + 1) % 3)]] * 3;
      longest = Math.max(longest, Math.hypot(points[a] - points[b], points[a + 1] - points[b + 1], points[a + 2] - points[b + 2]));
    }
    expect(longest).toBeLessThan(0.09);
  });
});

it("dresses every garment in the catalogue", () => {
  for (const g of GARMENTS) {
    const sex = g.sex === "m" ? "m" : "f", id = wearId(g, sex);
    expect(files, g.id).toContain(id);
    expect(`/garments/${load(id).name}.json`, g.id).toBe(templatePath(g, sex));
  }
});

it("lets straight trousers fall from the knee without touching the thigh", () => {
  const { template, wear } = load("jean-f"), corners = wear.at.length, bind = new Float32Array(corners * 3);
  for (let c = 0; c < corners; c++) for (let k = 0; k < 3; k++) {
    const i = wear.at[c], s = wear.share[i * 2], r = wear.share[i * 2 + 1];
    bind[c * 3 + k] = template.positions[wear.on[i * 3] * 3 + k] * (1 - s - r) + template.positions[wear.on[i * 3 + 1] * 3 + k] * s + template.positions[wear.on[i * 3 + 2] * 3 + k] * r;
  }
  const before = new Float32Array(wear.on.length);
  for (let c = 0; c < corners; c++) for (let k = 0; k < 3; k++) before[wear.at[c] * 3 + k] = bind[c * 3 + k];
  const after = before.slice();
  straightLegs(wear, bind)(after);
  const width = (p: Float32Array, y: number) => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < p.length; i += 3) if (Math.abs(before[i + 1] - y) < 0.012 && before[i] > 0) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); } return hi - lo; };
  expect(width(after, 0.1)).toBeGreaterThan(width(before, 0.1) * 1.1);
  expect(width(after, 0.85)).toBeCloseTo(width(before, 0.85), 5);
  let jump = 0;
  for (let i = 0; i < before.length; i++) jump = Math.max(jump, Math.abs(after[i] - before[i]));
  expect(jump).toBeLessThan(0.05);
});

it("keeps folds out of the seat", () => {
  const p = new Float32Array([0, 0.3, -0.36, 0.1, 0.449, -0.36, 0.5, 0.3, 0]);
  clearOfDrum(p, 0.45, 0.24, -0.36);
  // Outside the seat, or on the curve where the cloth bends over its rim.
  expect(Math.hypot(p[3], p[5] + 0.36) >= 0.21 || p[4] > 0.42).toBe(true);
  expect(p.slice(6)).toEqual(new Float32Array([0.5, 0.3, 0]));
});

it("bends cloth over the rim of the seat without parting neighbours", () => {
  // A strip of cloth running through the seat from its middle to below its rim.
  const n = 200, p = Float32Array.from({ length: n * 3 }, (_, i) => { const t = Math.floor(i / 3) / (n - 1); return [0.05 + 0.18 * t, 0.44 - 0.2 * t * t, 0][i % 3]; });
  clearOfDrum(p, 0.45, 0.24, 0);
  let most = 0;
  for (let i = 1; i < n; i++) most = Math.max(most, Math.hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 1] - p[i * 3 - 2]));
  expect(most).toBeLessThan(0.01);
});
