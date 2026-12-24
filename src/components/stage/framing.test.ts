import { readFileSync } from "node:fs";
import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { readSkeleton } from "@/body/glb";
import { FOV, REACH, besideTitle, frameFigure } from "./framing";

/** Highest drawn point at rest and in the reach move, fingertips included, metres. */
function heights(sex: "f" | "m") {
  const file = readFileSync(`public/models/${sex}.glb`), size = file.readUInt32LE(12);
  const { accessors, bufferViews, meshes } = JSON.parse(file.subarray(20, 20 + size).toString());
  const read = (i: number) => {
    const a = accessors[i], v = bufferViews[a.bufferView], from = 28 + size + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const n = a.type === "VEC3" ? 3 : 4, bytes = { 5126: 4, 5123: 2, 5121: 1 }[a.componentType as 5126]!, step = v.byteStride ?? n * bytes;
    const whole = a.componentType === 5126 ? 1 : a.normalized ? 2 ** (8 * bytes) - 1 : 1;
    return Array.from({ length: a.count * n }, (_, k) => {
      const o = from + Math.floor(k / n) * step + (k % n) * bytes;
      return (bytes === 4 ? file.readFloatLE(o) : bytes === 2 ? file.readUInt16LE(o) : file.readUInt8(o)) / whole;
    });
  };
  const clip = readSkeleton(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer).clips.reach;
  const bones = clip.matrices.length / clip.frames / 16, m = clip.matrices;
  let rest = 0, top = 0;
  for (const { primitives } of meshes) for (const { attributes } of primitives) {
    const p = read(attributes.POSITION), j = read(attributes.JOINTS_0), w = read(attributes.WEIGHTS_0);
    for (let v = 0; v < p.length / 3; v++) {
      rest = Math.max(rest, p[v * 3 + 1]);
      for (let f = 0; f < clip.frames; f += 6) {
        let y = 0;
        for (let k = v * 4; k < v * 4 + 4; k++) {
          const o = (f * bones + j[k]) * 16;
          if (w[k]) y += w[k] * (m[o + 1] * p[v * 3] + m[o + 5] * p[v * 3 + 1] + m[o + 9] * p[v * 3 + 2] + m[o + 13]);
        }
        top = Math.max(top, y);
      }
    }
  }
  return { rest, top };
}

describe("framing", () => {
  it.each(["f", "m"] as const)("knows how high body %s reaches", (sex) => {
    const { rest, top } = heights(sex);
    expect(top / rest).toBeGreaterThan(1.1);
    expect(top / rest).toBeLessThan(REACH);
  });

  it.each([[839, 615], [839, 800], [1100, 700], [375, 420], [375, 640], [700, 500], [624, 595], [528, 455]])("fits raised hands and feet in a %i by %i panel", (width, height) => {
    for (const cm of [145, 165, 176, 200]) for (const shift of [0, 0.09, besideTitle(width, height)]) {
      const { position, target } = frameFigure(width / height, cm, shift);
      const camera = new PerspectiveCamera(FOV, width / height, 0.1, 30);
      camera.position.set(...position);
      camera.lookAt(...target);
      camera.updateMatrixWorld();
      for (const y of [-0.05, (cm / 100) * REACH]) for (const x of [-0.4, 0.4]) {
        const p = new Vector3(x, y, 0).project(camera);
        expect(Math.abs(p.y), `height ${cm}, y ${y}`).toBeLessThan(0.98);
        expect(new Vector3(0.31, 0, 0.46).project(camera).y, "climbing step").toBeGreaterThan(-0.96);
        expect(Math.abs(p.x) + shift * 2, `height ${cm}, x ${x}`).toBeLessThan(1);
      }
    }
  });
});
