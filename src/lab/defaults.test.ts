import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { shapeBody, type Collider } from "@/body/shape";
import { USUAL, usualBody } from "./defaults";

it.each(["f", "m"] as const)("can really shape the %s dummy to every usual size", (sex) => {
  const collider = JSON.parse(readFileSync(`public/models/${sex}.collider.json`, "utf8")) as Collider;
  let last = 0;
  for (const [label, chest] of USUAL[sex]) {
    const body = usualBody(sex, chest, sex === "f" ? 165 : 176), shape = shapeBody(collider, body);
    for (const zone of ["bust", "waist", "hip"] as const) expect(Math.abs(shape.girths[zone] - body.girths[zone]!), `${label}, ${zone}`).toBeLessThan(1.5);
    expect(body.girths.hip!).toBeGreaterThan(last);
    last = body.girths.hip!;
  }
});
