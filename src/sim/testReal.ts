import { readFileSync } from "node:fs";
import { expect } from "vitest";
import { armSwing, swingArms } from "../body/arms";
import { readSkeleton, type Skeleton } from "../body/glb";
import { buildMotion } from "../body/motion";
import { shapeBody, type Collider } from "../body/shape";
import { ZONES, type BodyMeasurements, type BodyMotion, type GarmentTemplate, type Move, type SimResult } from "../contracts";
import { getFabric } from "../fit/fabrics";
import { getGarment, templatePath } from "../lib/catalog";
import { restShape } from "./rest";
import { simulate } from "./solver";

/** Runs catalogue garments on the real bodies and measures how the result would look. */

const BODY: Record<"f" | "m", BodyMeasurements> = {
  f: { sex: "f", heightCm: 165, girths: { bust: 92, waist: 74, hip: 100 } },
  m: { sex: "m", heightCm: 176, girths: { bust: 100, waist: 86, hip: 100 } },
};

const file = (path: string) => readFileSync(`${process.cwd()}/public/${path}`);
const json = <T>(path: string) => JSON.parse(file(path).toString("utf8")) as T;

const bodies = new Map<string, { collider: Collider; skeleton: Skeleton }>();
function bodyOf(sex: "f" | "m") {
  let known = bodies.get(sex);
  if (!known) {
    const glb = file(`models/${sex}.glb`);
    known = {
      collider: json<Collider>(`models/${sex}.collider.json`),
      skeleton: readSkeleton(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer),
    };
    bodies.set(sex, known);
  }
  return known;
}

export interface Look {
  size: string;
  rideUpCm: number;
  /** Share of threadwise edges stretched past the cloth's limit by more than 3 mm. */
  overstretched: number;
  /** 99th percentile distance from where the skeleton would carry the cloth, centimetres. */
  strayCm: number;
  /** 99th percentile frame-to-frame shake that the body's own motion does not explain, mm. */
  shakeMm: number;
  /** Share of trunk cloth beside a forearm or hand that lies outside it, so the arm is trapped. */
  trapped: number;
  /** Most sharply folded cloth on top of the shoulders in any frame, centimetres of fold line. */
  shoulderFoldCm: number;
  finite: boolean;
  ms: number;
}

/**
 * Looks from above at each height: seen from the middle of the trunk, cloth that belongs to the
 * trunk must end before the forearm or hand does. Cloth further out has wrapped around the arm.
 * Only arms at the side count. A hem may lie on the lap underneath hands that rest there.
 */
function trappedShare(result: SimResult, template: GarmentTemplate, motion: BodyMotion): number {
  const n = template.positions.length / 3, count = motion.bodyVertexCount;
  const sleeve = new Uint8Array(n);
  template.edgeZone.forEach((z, e) => { if (ZONES[z] === "upperarm") sleeve[template.edges[e * 2]] = sleeve[template.edges[e * 2 + 1]] = 1; });
  const forearm = [...motion.arms!.keys()].filter((b) => motion.arms![b] === 2);
  const trunk = [...motion.arms!.keys()].filter((b) => !motion.arms![b]);
  let beside = 0, outside = 0;
  for (let f = 0; f < result.frames; f += 6) {
    const at = (b: number, k: number) => motion.bodyPositions[(f * count + b) * 3 + k];
    let cx = 0, cz = 0;
    for (const b of trunk) { cx += at(b, 0) / trunk.length; cz += at(b, 2) / trunk.length; }
    const bin = (x: number, y: number, z: number) => `${Math.round(y / 0.03)},${Math.round(Math.atan2(z - cz, x - cx) / 0.2)}`;
    const reach = new Map<string, number>();
    for (const b of forearm) {
      if (Math.abs(at(b, 0) - cx) < Math.abs(at(b, 2) - cz)) continue;
      const id = bin(at(b, 0), at(b, 1), at(b, 2));
      reach.set(id, Math.max(reach.get(id) ?? 0, Math.hypot(at(b, 0) - cx, at(b, 2) - cz)));
    }
    for (let v = 0; v < n; v++) {
      if (sleeve[v]) continue;
      const i = (f * n + v) * 3, far = reach.get(bin(result.positions[i], result.positions[i + 1], result.positions[i + 2]));
      if (far === undefined) continue;
      beside++;
      if (Math.hypot(result.positions[i] - cx, result.positions[i + 2] - cz) > far + 0.005) outside++;
    }
  }
  return beside ? outside / beside : 0;
}

/** Lowest cloth that counts as the top of the shoulder in the standing template, metres. */
const SHOULDER_FLOOR = { f: 1.36, m: 1.4 };
/** Cloth this close to the middle of the body is neckline, metres. */
const NECK_HALF_WIDTH = 0.05;
const SHARP_FOLD = Math.cos((50 * Math.PI) / 180);

/** A roll of cloth standing beside the neck shows up as long lines where triangles turn sharply. */
function shoulderFoldCm(result: SimResult, template: GarmentTemplate, sex: "f" | "m"): number {
  const { triangles, positions } = template, n = positions.length / 3;
  const pairs: number[][] = [], open = new Map<string, number>();
  for (let t = 0; t < triangles.length; t++) {
    const first = t - (t % 3), a = triangles[t], b = triangles[first + ((t + 1) % 3)];
    if (positions[a * 3 + 1] < SHOULDER_FLOOR[sex] || Math.abs(positions[a * 3]) < NECK_HALF_WIDTH) continue;
    const id = a < b ? `${a},${b}` : `${b},${a}`, other = open.get(id);
    if (other === undefined) open.set(id, first);
    else pairs.push([a, b, other, first]);
  }
  let worst = 0;
  for (let f = 0; f < result.frames; f += 3) {
    const at = (v: number) => result.positions.subarray((f * n + v) * 3, (f * n + v) * 3 + 3);
    const facing = (t: number) => {
      const [p, q, r] = [at(triangles[t]), at(triangles[t + 1]), at(triangles[t + 2])];
      const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], w = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const m = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const size = Math.hypot(...m) || 1;
      return m.map((k) => k / size);
    };
    let folded = 0;
    for (const [a, b, one, two] of pairs) {
      const m = facing(one), k = facing(two), p = at(a), q = at(b);
      if (m[0] * k[0] + m[1] * k[1] + m[2] * k[2] < SHARP_FOLD) folded += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) * 100;
    }
    worst = Math.max(worst, folded);
  }
  return worst;
}

const percentile = (values: Float64Array, q: number) => values.sort()[Math.floor((values.length - 1) * q)];

function look(result: SimResult, template: GarmentTemplate, motion: BodyMotion, rest: ReturnType<typeof restShape>, limit: number, sex: "f" | "m", ms: number): Look {
  const n = template.positions.length / 3;
  const p = result.positions, t = motion.garmentTargets;
  const stray = new Float64Array(n * result.frames);
  for (let i = 0; i < stray.length; i++) stray[i] = Math.hypot(p[i * 3] - t[i * 3], p[i * 3 + 1] - t[i * 3 + 1], p[i * 3 + 2] - t[i * 3 + 2]) * 100;
  const shake = new Float64Array(n * (result.frames - 2));
  for (let i = 0; i < shake.length; i++) {
    let sum = 0;
    for (let k = 0; k < 3; k++) {
      const a = i * 3 + k, b = a + n * 3, c = b + n * 3;
      sum += (p[c] - t[c] - 2 * (p[b] - t[b]) + p[a] - t[a]) ** 2;
    }
    shake[i] = Math.sqrt(sum) * 1000;
  }
  let over = 0, counted = 0;
  for (let f = 0; f < result.frames; f += 5) {
    for (let e = 0; e < rest.length.length; e++) {
      if (rest.girthShare[e] > 0.15 && rest.girthShare[e] < 0.85) continue;
      const a = (f * n + template.edges[e * 2]) * 3, b = (f * n + template.edges[e * 2 + 1]) * 3;
      counted++;
      if (Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]) > rest.length[e] * (1 + limit) + 0.003) over++;
    }
  }
  return {
    size: result.size, rideUpCm: result.rideUpCm, overstretched: over / counted,
    strayCm: percentile(stray, 0.99), shakeMm: percentile(shake, 0.99),
    trapped: trappedShare(result, template, motion),
    shoulderFoldCm: shoulderFoldCm(result, template, sex),
    finite: p.every(Number.isFinite) && result.strain.every(Number.isFinite), ms,
  };
}

export function wear(garmentId: string, move: Move, sizes: string[]): Look[] {
  const garment = getGarment(garmentId)!;
  const sex = garment.sex as "f" | "m";
  const { collider, skeleton } = bodyOf(sex);
  const template = json<GarmentTemplate>(templatePath(garment, sex).slice(1));
  const shape = shapeBody(collider, BODY[sex]);
  const motion = buildMotion(collider, shape, swingArms(skeleton, skeleton.clips[move], armSwing(collider, shape, skeleton)).clip, template);
  const fabric = getFabric(garment.fabricId)!;
  return garment.sizes.filter((s) => sizes.includes(s.label)).map((size) => {
    const start = performance.now();
    const result = simulate({ template, size, fabric, motion });
    const ms = performance.now() - start;
    const seen = look(result, template, motion, restShape(template, size, motion.garmentTargets), fabric.maxStretch, sex, ms);
    console.log(
      `${garmentId} ${move} ${size.label}: ride ${seen.rideUpCm.toFixed(1)} cm, stray ${seen.strayCm.toFixed(1)} cm, ` +
      `shake ${seen.shakeMm.toFixed(1)} mm, over limit ${(seen.overstretched * 100).toFixed(2)}%, trapped ${(seen.trapped * 100).toFixed(1)}%, ` +
      `shoulder folds ${seen.shoulderFoldCm.toFixed(0)} cm, ${ms.toFixed(0)} ms`,
    );
    return seen;
  });
}

/** Loose limits: they catch cloth that is flung, dragged or torn, not small differences in drape. */
export function expectWearable(looks: Look[], strayCm = 10): void {
  for (const l of looks) {
    expect(l.finite).toBe(true);
    expect(l.strayCm).toBeLessThan(strayCm);
    expect(l.shakeMm).toBeLessThan(12);
    expect(l.overstretched).toBeLessThan(0.1);
  }
  // Ride-up should change gradually from one size to the next.
  for (let i = 1; i < looks.length; i++) expect(Math.abs(looks[i].rideUpCm - looks[i - 1].rideUpCm)).toBeLessThan(3);
}
