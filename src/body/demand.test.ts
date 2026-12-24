import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MOVES, type GarmentTemplate } from "@/contracts";
import { getFabric } from "@/fit/fabrics";
import { GARMENTS } from "@/lib/catalog";
import { DEFAULT_BODY } from "@/lab/defaults";
import { bodyGirths, zoneStrains } from "./demand";
import { readSkeleton } from "./glb";
import { buildMotion } from "./motion";
import { morphed, shapeBody, type Collider } from "./shape";

const file = (p: string) => readFileSync(`${process.cwd()}/public/${p}`);
const json = <T,>(p: string) => JSON.parse(file(p).toString()) as T;

describe.each(["f", "m"] as const)("girth demand on body %s", (sex) => {
  const b = file(`models/${sex}.glb`);
  const skeleton = readSkeleton(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  const collider = json<Collider>(`models/${sex}.collider.json`);
  const shape = shapeBody(collider, DEFAULT_BODY[sex]);
  const template = json<GarmentTemplate>(`garments/tee-${sex}.json`);
  const runs = Object.fromEntries(MOVES.map((m) => {
    const motion = buildMotion(collider, shape, skeleton.clips[m], template);
    return [m, bodyGirths(collider, shape, motion, morphed(collider, shape.morphs), skeleton.clips[m])];
  }));

  it("grows at the hip when sitting and hardly at all at the waist when walking", () => {
    const peak = (m: string, z: "hip" | "waist") => Math.max(...runs[m][z]) / shape.girths[z] - 1;
    expect(peak("sit", "hip")).toBeGreaterThan(0.03);
    expect(peak("sit", "hip")).toBeLessThan(0.15);
    expect(peak("walk", "waist")).toBeLessThan(0.02);
  });

  it.runIf(sex === "f")("grows at the hip like the women measured in published studies", () => {
    // From standing to sitting: 3.0% by tape, 7.0% between marks on the skin. Sources in docs/measured.md.
    const grown = Math.max(...runs.sit.hip) / runs.sit.hip[0] - 1;
    expect(grown).toBeGreaterThan(0.03);
    expect(Math.abs(grown - 0.0704)).toBeLessThan(0.025);
  });

  it("lets the chest widen a little when reaching, as shoulder blades do, and not by a tenth", () => {
    const grown = Math.max(...runs.reach.bust) / shape.girths.bust - 1;
    expect(grown).toBeGreaterThan(0.01);
    expect(grown).toBeLessThan(0.07);
  });

  it("treats a top's loose hem the same in every move", () => {
    const shirt = GARMENTS.find((g) => g.kind === "shirt" && g.sex === sex)!;
    const hip = MOVES.map((m) => zoneStrains(runs[m], shirt.sizes[0], "shirt").find((z) => z.zone === "hip")!.peak);
    expect(Math.max(...hip) - Math.min(...hip)).toBeLessThan(0.01);
  });

  it("never rates a bigger size tighter, for every garment and move", () => {
    for (const g of GARMENTS.filter((x) => x.sex === sex)) {
      for (const m of MOVES) {
        const rows = g.sizes.map((s) => zoneStrains(runs[m], s, g.kind));
        rows.slice(1).forEach((r, i) => r.forEach((z, k) => expect(z.peak).toBeLessThanOrEqual(rows[i][k].peak)));
      }
      const f = getFabric(g.fabricId)!;
      console.log(`${g.id} (${f.comfortStretch * 100}% / ${f.maxStretch * 100}%)\n` + g.sizes.map((s) => `  ${s.label.padEnd(3)}` + MOVES.map((m) => {
        const w = zoneStrains(runs[m], s, g.kind).reduce((a, z) => (z.peak > a.peak ? z : a));
        return `${m} ${(w.peak * 100).toFixed(1)}% ${w.zone}`.padEnd(20);
      }).join("")).join("\n"));
    }
  });
});
