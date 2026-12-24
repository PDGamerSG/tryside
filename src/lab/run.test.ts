import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { MOVES, type GarmentTemplate } from "@/contracts";
import type { Collider } from "@/body/shape";
import { getGarment } from "@/lib/catalog";
import { DEFAULT_BODY } from "./defaults";
import { labFiles } from "./files";
import { measure, readSkeleton, runJob } from "./run";

const file = (path: string) => readFileSync(`${process.cwd()}/public${path}`);

it("measures the same tightness with and without the cloth", () => {
  const g = getGarment("jersey-tee-f")!, body = DEFAULT_BODY.f, url = labFiles(g, "f"), rig = file(url.rig);
  const collider = JSON.parse(file(url.collider).toString()) as Collider, template = JSON.parse(file(url.template).toString()) as GarmentTemplate;
  const skeleton = readSkeleton(rig.buffer.slice(rig.byteOffset, rig.byteOffset + rig.byteLength) as ArrayBuffer);
  const all = measure({ body, kind: g.kind, sizes: g.sizes }, { collider, skeleton });
  expect(all).toHaveLength(g.sizes.length * MOVES.length);
  const { rideUpCm, ...rest } = runJob({ body, kind: g.kind, cut: g.cut, fabricId: g.fabricId, size: g.sizes[1], move: "reach" }, { collider, skeleton, template }).summary;
  expect(Number.isFinite(rideUpCm)).toBe(true);
  expect(all.find((r) => r.size === g.sizes[1].label && r.move === "reach")).toEqual(rest);
}, 120_000);
