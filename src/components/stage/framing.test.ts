import { readFileSync } from "node:fs";
import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { readSkeleton } from "@/body/glb";
import { MOVES } from "@/contracts";
import { FOV, REACH, closeUp } from "./framing";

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

  it.each([[1008, 836], [839, 615], [1100, 700], [375, 560], [624, 595]])("keeps head, hands and feet in a %i by %i panel through every move", (width, height) => {
    const room = { left: 0.02, right: 0.1, top: 0.09, bottom: 0.25 };
    for (const move of MOVES) for (const cm of [150, 165, 190]) for (const wide of [0, 0.92]) for (let at = 0; at <= 1; at += 0.05) {
      const { y, distance } = closeUp({ aspect: width / height, move, at, tall: cm / 100, wide, room });
      const camera = new PerspectiveCamera(FOV, width / height, 0.1, 30);
      camera.position.set(0, y + 0.07 * distance, distance);
      camera.lookAt(0, y, 0);
      camera.setViewOffset(width, height, -((room.left - room.right) / 2) * width, -((room.top - room.bottom) / 2) * height, width, height);
      camera.updateMatrixWorld();
      // The free part of the panel, in the camera's units from -1 to 1.
      const up = 1 - room.top * 2, down = -1 + room.bottom * 2, tall = Math.max(1.65, cm / 100);
      const rest = move === "reach" && at > 0.35 && at < 0.65 ? REACH : move === "sit" || move === "bend" ? (at < 0.02 || at > 0.98 ? 1 : 0) : 1;
      if (rest) expect(new Vector3(0, tall * rest, 0).project(camera).y, `${move} ${cm} at ${at}`).toBeLessThan(up + 0.04);
      expect(new Vector3(0, 0, 0).project(camera).y, `${move} ${cm} feet`).toBeGreaterThan(down - 0.04);
      expect(new Vector3(wide / 2 + 0.3, y, 0).project(camera).x, `${move} side`).toBeLessThan(1 - room.right * 2 + 0.04);
    }
  });
});
