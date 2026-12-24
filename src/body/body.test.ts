import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MOVES, type BodySex, type GarmentTemplate } from "@/contracts";
import { armPose, carryArms } from "./arms";
import { readSkeleton } from "./glb";
import { buildMotion } from "./motion";
import { shapeBody, tapeGirth, type Collider } from "./shape";

const file = (p: string) => readFileSync(`${process.cwd()}/public/${p}`);
const json = <T,>(p: string) => JSON.parse(file(p).toString()) as T;
const glb = (name: string) => { const b = file(`models/${name}.glb`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

describe.each<BodySex>(["f", "m"])("body %s", (sex) => {
  const collider = json<Collider>(`models/${sex}.collider.json`);
  const skeleton = readSkeleton(glb(sex));

  it("has the same skeleton and moves in the small file the test loads", () => {
    // If this fails after a rebuild, run: pnpm tsx tools/lab/rig.mts
    expect(readSkeleton(glb(`${sex}.rig`))).toEqual(skeleton);
  });

  it("uses the same bone order in the model, collider and garments", () => {
    expect(skeleton.bones).toEqual(collider.bones);
    expect(json<GarmentTemplate>(`garments/tee-${sex}.json`).bones).toEqual(collider.bones);
  });

  it("has all five moves on every frame", () => {
    for (const m of MOVES) expect(skeleton.clips[m].frames).toBeGreaterThan(60);
  });

  it("measures its own neutral girths", () => {
    for (const t of Object.values(collider.tapes)) expect(tapeGirth(collider.positions, t)).toBeCloseTo(t.girthCm, 0);
  });

  it.each(sex === "f"
    ? [[158, 84, 66, 92], [165, 92, 74, 100], [168, 108, 92, 114], [175, 88, 70, 96]]
    : [[170, 92, 78, 94], [178, 100, 86, 100], [183, 114, 104, 112]])("matches a %i cm body with %i / %i / %i", (heightCm, bust, waist, hip) => {
    const s = shapeBody(collider, { sex, heightCm, girths: { bust, waist, hip } });
    console.log(sex, heightCm, "error cm", s.errorCm.toFixed(2), "girths", Object.entries(s.girths).map(([z, g]) => `${z} ${g.toFixed(1)}`).join(", "));
    expect(s.errorCm).toBeLessThan(1);
    expect(s.estimated).toEqual(["thigh", "upperarm", "neck"]);
  });

  it("never crosses the arms, in any move", () => {
    const shape = shapeBody(collider, { sex, heightCm: collider.heightCm, girths: {} });
    const template = json<GarmentTemplate>(`garments/tee-${sex}.json`);
    const strongest = (v: number) => {
      let best = 0;
      for (let k = 1; k < 4; k++) if (collider.skinWeight[v * 4 + k] > collider.skinWeight[v * 4 + best]) best = k;
      return collider.bones[collider.skinIndex[v * 4 + best]];
    };
    const bones = Array.from({ length: collider.positions.length / 3 }, (_, v) => strongest(v));
    for (const m of MOVES) {
      const mo = buildMotion(collider, shape, skeleton.clips[m], template);
      for (let f = 0; f < mo.frames; f += 3) {
        const middle = (side: string) => {
          const x = bones.flatMap((b, v) => (b.includes(side + "ForeArm") ? [mo.bodyPositions[(f * bones.length + v) * 3]] : []));
          return x.reduce((a, b) => a + b, 0) / x.length;
        };
        // The body faces +Z, so its left is at +X. Forearms closer than this would touch.
        expect(middle("Left") - middle("Right"), `${m} frame ${f}`).toBeGreaterThan(0.1);
      }
    }
  });

  it.each(sex === "f"
    ? [[150, 80, 62, 86], [165, 92, 74, 100], [165, 112, 96, 120], [185, 115, 100, 122]]
    : [[160, 116, 108, 112], [176, 100, 86, 100], [176, 118, 108, 116], [190, 92, 74, 90]])("rests its hands on its lap at %i cm and %i / %i / %i", (heightCm, bust, waist, hip) => {
    const shape = shapeBody(collider, { sex, heightCm, girths: { bust, waist, hip } });
    const { clip } = carryArms(skeleton, skeleton.clips.sit, armPose(collider, shape, skeleton));
    const mo = buildMotion(collider, shape, clip, json<GarmentTemplate>(`garments/trousers-${sex}.json`));
    const n = mo.bodyVertexCount, f = Math.floor(clip.frames / 2), bones = skeleton.bones.length;
    const heights = skeleton.bones.flatMap((name, b) => {
      if (!/Hand(Index|Middle|Ring|Pinky)\d$/.test(name)) return [];
      const at = [0, 1, 2].map((k) => clip.joints[(f * bones + b) * 3 + k] * shape.scale);
      let near = Infinity, height = 0;
      for (let v = 0; v < n; v++) {
        if (mo.arms![v]) continue;
        const d = at.map((x, k) => x - mo.bodyPositions[(f * n + v) * 3 + k]), size = Math.hypot(...d);
        if (size < near) { near = size; height = d.reduce((sum, x, k) => sum + x * mo.bodyNormals[(f * n + v) * 3 + k], 0); }
      }
      return [height * 100];
    });
    // The joints run through the middle of the fingers, so 4.5 cm leaves room for flesh and cloth.
    expect(Math.min(...heights)).toBeGreaterThan(4.3);
    expect(Math.min(...heights)).toBeLessThan(4.9);
  });

  // Bodies share one set of moves, so wide hips would otherwise swallow the hands.
  it.each(sex === "f"
    ? [[150, 80, 62, 86], [165, 92, 74, 100], [165, 112, 96, 120], [185, 115, 100, 122]]
    : [[160, 116, 108, 112], [176, 100, 86, 100], [176, 118, 108, 116], [190, 92, 74, 90]])("walks with its hands outside its hips at %i cm and %i / %i / %i", (heightCm, bust, waist, hip) => {
    const shape = shapeBody(collider, { sex, heightCm, girths: { bust, waist, hip } });
    const { clip } = carryArms(skeleton, skeleton.clips.walk, armPose(collider, shape, skeleton));
    const mo = buildMotion(collider, shape, clip, json<GarmentTemplate>(`garments/trousers-${sex}.json`));
    const n = mo.bodyVertexCount, all = Array.from({ length: n }, (_, v) => v);
    const hands = all.filter((v) => mo.arms![v] === 2), trunk = all.filter((v) => !mo.arms![v]);
    let least = Infinity;
    for (let f = 0; f < mo.frames; f += 6) for (const h of hands) {
      const gap = (b: number) => [0, 1, 2].map((k) => mo.bodyPositions[(f * n + h) * 3 + k] - mo.bodyPositions[(f * n + b) * 3 + k]);
      let near = Infinity, height = 0;
      for (const b of trunk) {
        const d = gap(b), size = Math.hypot(...d);
        if (size < near) { near = size; height = d.reduce((sum, x, k) => sum + x * mo.bodyNormals[(f * n + b) * 3 + k], 0); }
      }
      least = Math.min(least, height);
    }
    expect(least * 100).toBeGreaterThan(0.7);
  }, 30_000);

  it("keeps the feet on the floor and the body whole through each move", () => {
    const shape = shapeBody(collider, { sex, heightCm: collider.heightCm, girths: {} });
    const template = json<GarmentTemplate>(`garments/trousers-${sex}.json`);
    for (const m of MOVES) {
      const mo = buildMotion(collider, shape, skeleton.clips[m], template);
      const size = mo.bodyVertexCount * 3;
      let low = Infinity, drift = 0;
      const hip: number[] = [], thigh: number[] = [];
      for (let f = 0; f < mo.frames; f++) {
        let l = Infinity;
        for (let i = f * size + 1; i < (f + 1) * size; i += 3) l = Math.min(l, mo.bodyPositions[i]);
        low = Math.min(low, l);
        drift = Math.max(drift, l);
        hip.push(tapeGirth(mo.bodyPositions, { ...collider.tapes.hip, normal: [0, 1, 0] }, f * size));
        thigh.push(tapeGirth(mo.bodyPositions, collider.tapes.thigh, f * size));
      }
      console.log(sex, m, "floor", (low * 100).toFixed(1), "to", (drift * 100).toFixed(1), "cm");
      expect(low).toBeGreaterThan(-0.06);
      expect(drift).toBeLessThan(0.06);
      expect(mo.garmentTargets.every(Number.isFinite)).toBe(true);
    }
  });
});
