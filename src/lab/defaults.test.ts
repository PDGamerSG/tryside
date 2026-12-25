import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { shapeBody, type Collider } from "@/body/shape";
import { SAMPLE_BODIES } from "./defaults";

it.each(["f", "m"] as const)("can really shape the %s dummy to every sample body", (sex) => {
  const collider = JSON.parse(readFileSync(`public/models/${sex}.collider.json`, "utf8")) as Collider;
  for (const body of SAMPLE_BODIES[sex]) {
    const shape = shapeBody(collider, body);
    for (const zone of ["bust", "waist", "hip"] as const) expect(shape.girths[zone], `${body.heightCm} cm, ${zone}`).toBeCloseTo(body.girths[zone]!, 0);
  }
  expect(new Set(SAMPLE_BODIES[sex].map((b) => b.heightCm)).size).toBe(SAMPLE_BODIES[sex].length);
});
