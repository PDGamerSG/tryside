import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { Collider } from "@/body/shape";
import { getFabric } from "@/fit/fabrics";
import { buildReport } from "@/fit/rate";
import { GARMENTS } from "@/lib/catalog";
import { DEFAULT_BODY, USUAL, usualBody } from "./defaults";
import { personFiles } from "./files";
import { measure, readSkeleton } from "./run";

const file = (path: string) => readFileSync(`public${path.split("?")[0]}`);

it("lets most people keep the letter they usually wear, and never moves anyone by more than one", () => {
  const all: { garment: string; step: number | null }[] = [];
  for (const sex of ["f", "m"] as const) {
    const url = personFiles(sex), rig = file(url.rig);
    const body = { collider: JSON.parse(file(url.collider).toString()) as Collider, skeleton: readSkeleton(rig.buffer.slice(rig.byteOffset, rig.byteOffset + rig.byteLength) as ArrayBuffer) };
    for (const g of GARMENTS.filter((x) => x.sex === sex)) for (const [usual, chest] of USUAL[sex]) {
      const at = g.sizes.findIndex((s) => s.label === usual), who = usualBody(sex, chest, DEFAULT_BODY[sex].heightCm);
      const { recommended, reasons } = buildReport(g, who, getFabric(g.fabricId)!, measure({ body: who, kind: g.kind, sizes: g.sizes }, body).map((r) => ({ ...r, rideUpCm: 0 })), usual);
      if (at >= 0) all.push({ garment: g.id, step: recommended ? g.sizes.findIndex((s) => s.label === recommended) - at : null });
      // Someone larger than every size is told about the largest, not about whichever came first.
      else if (usual === "XXL" && !recommended) expect(reasons[1], g.id).toMatch(/^XL comes closest/);
    }
  }
  expect(all.filter((x) => x.step === 0).length).toBeGreaterThanOrEqual(32);
  for (const x of all) if (x.step !== null) expect(Math.abs(x.step), x.garment).toBeLessThanOrEqual(1);
  // The rigid jean is the one garment meant to run small.
  expect(new Set(all.filter((x) => x.step !== 0).map((x) => x.garment))).toEqual(new Set(["rigid-jean-f"]));
}, 60_000);
