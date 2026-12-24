import type { BodyMotion, GarmentTemplate, Move, Zone } from "@/contracts";
import { armSwing, swingArms } from "@/body/arms";
import { readSkeleton, type Skeleton } from "@/body/glb";
import { buildMotion } from "@/body/motion";
import { bodyGirths, vertexStrain, zoneStrains } from "@/body/demand";
import { morphed, shapeBody, type BodyShape, type Collider } from "@/body/shape";
import { getFabric } from "@/fit/fabrics";
import { simulate } from "@/sim/solver";
import { POSITION_UNIT, SEAT, STRAIN_UNIT, type LabJob, type LabResult } from "./protocol";

export interface Assets {
  collider: Collider;
  skeleton: Skeleton;
  template: GarmentTemplate;
}

/** Lowest point of the named bones' skin at the middle of a move: where the stool or step must be. */
function propHeight(collider: Collider, motion: BodyMotion): number | null {
  const wanted: Partial<Record<Move, (bone: string) => boolean>> = {
    sit: (b) => b.endsWith("Hips"),
    climb: (b) => b.endsWith("LeftFoot") || b.endsWith("LeftToeBase"),
  };
  const match = wanted[motion.move];
  if (!match) return null;
  const frame = Math.floor(motion.frames / 2), n = motion.bodyVertexCount;
  let low = Infinity;
  for (let v = 0; v < n; v++) {
    let best = 0;
    for (let k = 1; k < 4; k++) if (collider.skinWeight[v * 4 + k] > collider.skinWeight[v * 4 + best]) best = k;
    if (match(collider.bones[collider.skinIndex[v * 4 + best]])) low = Math.min(low, motion.bodyPositions[(frame * n + v) * 3 + 1]);
  }
  return Number.isFinite(low) ? low : null;
}

/**
 * Irons out solver noise before drawing. Each round shrinks slightly and then grows back, so
 * real folds stay and the garment keeps its size. Open edges only follow their own loop.
 */
function iron(positions: Float32Array, template: GarmentTemplate, frames: number, rounds = 5) {
  const n = template.positions.length / 3, uses = new Map<string, number>();
  const id = (a: number, b: number) => (a < b ? a * n + b : b * n + a).toString();
  for (let i = 0; i < template.triangles.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const e = id(template.triangles[i + k], template.triangles[i + ((k + 1) % 3)]);
      uses.set(e, (uses.get(e) ?? 0) + 1);
    }
  const edge = new Uint8Array(n), pairs: number[] = [];
  const all = template.edges;
  for (let e = 0; e < all.length; e += 2) if (uses.get(id(all[e], all[e + 1])) === 1) edge[all[e]] = edge[all[e + 1]] = 1;
  for (let e = 0; e < all.length; e += 2) {
    const [a, b] = [all[e], all[e + 1]], open = uses.get(id(a, b)) === 1;
    if (open || !edge[a]) pairs.push(a, b);
    if (open || !edge[b]) pairs.push(b, a);
  }
  const count = new Float32Array(n);
  for (let i = 0; i < pairs.length; i += 2) count[pairs[i]]++;
  // An open edge has no cloth on its far side to steady it, so it gets extra rounds along its line.
  // These grow back as well, or a neckline would shrink by a tenth and cut into the neck.
  const rim: number[] = [];
  for (let i = 0; i < pairs.length; i += 2) if (edge[pairs[i]] && edge[pairs[i + 1]]) rim.push(pairs[i], pairs[i + 1]);
  const rimVerts = [...new Set(rim.filter((_, i) => i % 2 === 0))];
  const sum = new Float32Array(n * 3);
  for (let f = 0; f < frames; f++) {
    const o = f * n * 3;
    for (let r = 0; r < rounds; r++)
      for (const step of [0.5, -0.52]) {
        sum.fill(0);
        for (let i = 0; i < pairs.length; i += 2) {
          const a = pairs[i] * 3, b = pairs[i + 1] * 3;
          sum[a] += positions[o + b]; sum[a + 1] += positions[o + b + 1]; sum[a + 2] += positions[o + b + 2];
        }
        for (let v = 0; v < n; v++) {
          if (!count[v]) continue;
          for (let c = 0; c < 3; c++) positions[o + v * 3 + c] += step * (sum[v * 3 + c] / count[v] - positions[o + v * 3 + c]);
        }
      }
    for (let r = 0; r < 24; r++) {
      for (const v of rimVerts) sum[v * 3] = sum[v * 3 + 1] = sum[v * 3 + 2] = 0;
      for (let i = 0; i < rim.length; i += 2) for (let c = 0; c < 3; c++) sum[rim[i] * 3 + c] += positions[o + rim[i + 1] * 3 + c];
      for (const v of rimVerts) for (let c = 0; c < 3; c++) positions[o + v * 3 + c] += (r % 2 ? -0.52 : 0.5) * (sum[v * 3 + c] / count[v] - positions[o + v * 3 + c]);
    }
  }
}

/** Skirts and hems slide off the edge of the stool instead of passing through it. */
function clearSeat(positions: Float32Array, top: number, scale: number) {
  const z0 = -SEAT.back * scale, edge = SEAT.radius + 0.006;
  for (let i = 0; i < positions.length; i += 3) {
    if (positions[i + 1] > top) continue;
    const x = positions[i], z = positions[i + 2] - z0, r = Math.hypot(x, z);
    if (r >= edge || r < 1e-4) continue;
    // Just under the surface it belongs on top. Deeper than that it has slipped over the edge.
    if (top - positions[i + 1] < edge - r) positions[i + 1] = top + 0.002;
    else { positions[i] = (x / r) * edge; positions[i + 2] = z0 + (z / r) * edge; }
  }
}

interface Prepared { shape: BodyShape; turns: Float32Array; motion: BodyMotion; girths: Record<Zone, Float32Array> }
export type Memo = Map<string, Prepared>;

const now = () => performance.now();

export function runJob(job: LabJob, assets: Assets, memo: Memo = new Map()): LabResult {
  const start = now();
  const fabric = getFabric(job.fabricId);
  if (!fabric) throw new Error(`Unknown fabric ${job.fabricId}`);
  const key = JSON.stringify([job.body, assets.template.id, job.move]);
  let known = memo.get(key);
  if (!known) {
    const shape = shapeBody(assets.collider, job.body);
    const { clip, turns } = swingArms(assets.skeleton, assets.skeleton.clips[job.move], armSwing(assets.collider, shape, assets.skeleton));
    const motion = buildMotion(assets.collider, shape, clip, assets.template);
    known = { shape, turns, motion, girths: bodyGirths(assets.collider, shape, motion, morphed(assets.collider, shape.morphs), clip) };
    if (memo.size > 5) memo.delete(memo.keys().next().value!);
    memo.set(key, known);
  }
  const cloth = simulate({ template: assets.template, size: job.size, fabric, motion: known.motion });
  const propY = propHeight(assets.collider, known.motion);
  if (job.move === "sit" && propY !== null) clearSeat(cloth.positions, propY - 0.004, known.shape.scale);
  iron(cloth.positions, assets.template, known.motion.frames);
  // The verdict comes from how much the moving body grows, not from the cloth solver's contact
  // forces: it can be checked by hand and never rates a bigger size tighter. The solver gives
  // the drape and how far the hem rides up.
  const zones = zoneStrains(known.girths, job.size, job.kind);
  const tightest = zones.reduce((a, z) => (z.peak > a.peak ? z : a), zones[0]);
  const summary = { move: job.move, size: job.size.label, frames: known.motion.frames, rideUpCm: cloth.rideUpCm, zones, worstFrame: tightest && tightest.peak > 0 ? tightest.frame : Math.floor(known.motion.frames / 2) };
  const strain = vertexStrain(assets.collider, known.girths, job.size, assets.template, known.motion.frames);
  const p = new Int16Array(cloth.positions.length), s = new Uint8Array(strain.length);
  for (let i = 0; i < p.length; i++) p[i] = Math.round(cloth.positions[i] / POSITION_UNIT);
  for (let i = 0; i < s.length; i++) s[i] = Math.min(255, Math.round(strain[i] / STRAIN_UNIT));
  return {
    move: job.move, size: job.size.label, fps: known.motion.fps, frames: known.motion.frames,
    vertices: assets.template.positions.length / 3, positions: p, strain: s, summary,
    shape: known.shape, turns: known.turns, propY, ms: now() - start,
  };
}

export { readSkeleton };
