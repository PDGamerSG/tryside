import { ZONES, type BodyMotion, type GarmentKind, type GarmentSize, type GarmentTemplate, type Zone, type ZoneStrain } from "@/contracts";
import type { Clip } from "./glb";
import { skin } from "./motion";
import type { BodyShape, Collider } from "./shape";

/** Cloth thickness and the air under it add a little to the girth a garment has to cover. */
const LAYER_CM = 0.6;

interface Line { a: number[]; b: number[]; t: number[]; order: number[] }

/** The tape line's points in order around the body, taken from the neutral pose. */
function trace(collider: Collider, zone: Zone): Line {
  const { a, b, t, normal: n } = collider.tapes[zone];
  const at = (k: number, c: number) => collider.positions[a[k] * 3 + c] * (1 - t[k]) + collider.positions[b[k] * 3 + c] * t[k];
  const p = a.map((_, k) => [at(k, 0), at(k, 1), at(k, 2)]);
  const mid = [0, 1, 2].map((c) => p.reduce((s, q) => s + q[c], 0) / p.length);
  const seed = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const d = seed[0] * n[0] + seed[1] * n[1] + seed[2] * n[2];
  const u = seed.map((x, c) => x - d * n[c]);
  const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  const angle = p.map((q) => Math.atan2(q.reduce((s, x, c) => s + (x - mid[c]) * v[c], 0), q.reduce((s, x, c) => s + (x - mid[c]) * u[c], 0)));
  return { a, b, t, order: angle.map((_, i) => i).sort((i, j) => angle[i] - angle[j]) };
}

function length(p: ArrayLike<number>, o: number, l: Line): number {
  let sum = 0;
  let px = 0, py = 0, pz = 0;
  for (let i = 0; i <= l.order.length; i++) {
    const k = l.order[i % l.order.length], a = o + l.a[k] * 3, b = o + l.b[k] * 3, t = l.t[k];
    const x = p[a] * (1 - t) + p[b] * t, y = p[a + 1] * (1 - t) + p[b + 1] * t, z = p[a + 2] * (1 - t) + p[b + 2] * t;
    if (i) sum += Math.hypot(x - px, y - py, z - pz);
    px = x; py = y; pz = z;
  }
  return sum;
}

const median3 = (x: Float32Array, i: number) => {
  const a = x[Math.max(0, i - 1)], b = x[i], c = x[Math.min(x.length - 1, i + 1)];
  return Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
};

/**
 * The trunk as it moves without the arms pulling its skin along.
 *
 * A chest tape rests on the ribs and shoulder blades. Shoulder blades spread when someone reaches,
 * so they count. Skin near the armpit also follows the upper arm in a simple skeleton, which made a
 * man's chest "grow" by over 10%. That share is left out, and the skin follows its trunk bones in the
 * proportion it already has. Counting it as still would make the chest look steadier than it is.
 * Measured chests hardly change with raised arms while the back widens by 9%, so this sits between the
 * two and is a judgement. See docs/measured.md.
 */
function trunkOnly(collider: Collider, shape: BodyShape, clip: Clip, rest: Float32Array): Float32Array {
  const chest = collider.bones.findIndex((b) => b.endsWith("Spine2")), arm = collider.bones.map((b) => /Arm|Hand/.test(b));
  const index = Array.from(collider.skinIndex), weight = Array.from(collider.skinWeight);
  for (let v = 0; v < index.length; v += 4) {
    let trunk = 0;
    for (let k = v; k < v + 4; k++) if (!arm[index[k]]) trunk += weight[k];
    for (let k = v; k < v + 4; k++) {
      if (trunk > 0.001) weight[k] = arm[index[k]] ? 0 : weight[k] / trunk;
      else index[k] = chest;
    }
  }
  const out = new Float32Array(clip.frames * rest.length), bones = clip.matrices.length / clip.frames / 16;
  for (let f = 0; f < clip.frames; f++) skin(out, f * rest.length, rest, index, weight, clip.matrices, f * bones * 16, shape.scale);
  return out;
}

/**
 * Girth of the moving body in each zone, centimetres per frame.
 *
 * A line drawn on the skin at the tape's position gets longer as the body bends. That growth is
 * applied to the shopper's own tape measurement, so the pose the tape is matched in gives back exactly their number.
 */
export function bodyGirths(collider: Collider, shape: BodyShape, motion: Pick<BodyMotion, "frames" | "bodyPositions" | "bodyVertexCount">, rest: Float32Array, clip: Clip): Record<Zone, Float32Array> {
  const trunk = trunkOnly(collider, shape, clip, rest);
  return Object.fromEntries(ZONES.map((z) => {
    const line = trace(collider, z), still = length(rest, 0, line) * shape.scale;
    const raw = new Float32Array(motion.frames), from = z === "bust" ? trunk : motion.bodyPositions;
    for (let f = 0; f < motion.frames; f++) raw[f] = (length(from, f * motion.bodyVertexCount * 3, line) / still) * shape.girths[z];
    return [z, raw.map((_, i) => median3(raw, i))];
  })) as Record<Zone, Float32Array>;
}

/**
 * How far past its own girth a size would have to stretch to go round the moving body.
 * Negative means spare room. A bigger garment can never come out tighter than a smaller one.
 */
export function girthStrain(bodyCm: number, garmentCm: number): number {
  return (bodyCm + LAYER_CM) / garmentCm - 1;
}

export function zoneStrains(girths: Record<Zone, Float32Array>, size: GarmentSize, kind: GarmentKind): ZoneStrain[] {
  return ZONES.filter((z) => size.girths[z] !== undefined).map((zone) => {
    const g = seen(girths[zone], zone, kind);
    let frame = 0;
    g.forEach((x, i) => { if (x > g[frame]) frame = i; });
    return { zone, peak: Math.max(0, girthStrain(g[frame], size.girths[zone]!)), frame };
  });
}

/** The stretch at whichever place is tightest, frame by frame. */
export function strainTrace(girths: Record<Zone, Float32Array>, size: GarmentSize, kind: GarmentKind, frames: number): number[] {
  const zones = ZONES.filter((z) => size.girths[z] !== undefined).map((z) => ({ g: seen(girths[z], z, kind), cm: size.girths[z]! }));
  return Array.from({ length: frames }, (_, f) => zones.reduce((most, { g, cm }) => Math.max(most, girthStrain(g[Math.min(f, g.length - 1)], cm)), 0));
}

/**
 * A top ends at the hip with a loose hem. When the hip widens the hem slides up instead of
 * stretching, so only the standing girth counts there. The slide shows up as ride-up.
 */
function seen(g: Float32Array, zone: Zone, kind: GarmentKind): Float32Array {
  return zone === "hip" && (kind === "tee" || kind === "shirt") ? Float32Array.of(g.reduce((low, x) => Math.min(low, x))) : g;
}

/** Strain per frame and garment vertex for colouring, faded between the zones a vertex lies in. */
export function vertexStrain(collider: Collider, girths: Record<Zone, Float32Array>, size: GarmentSize, template: GarmentTemplate, frames: number): Float32Array {
  const n = template.positions.length / 3;
  const zones = ZONES.filter((z) => size.girths[z] !== undefined);
  const limb = new Int8Array(n).fill(-1);
  template.edgeZone.forEach((z, e) => {
    if (ZONES[z] !== "upperarm" && ZONES[z] !== "thigh") return;
    limb[template.edges[e * 2]] = limb[template.edges[e * 2 + 1]] = z;
  });
  const weight = zones.map((zone) => {
    const y = collider.tapes[zone].y, onLimb = zone === "upperarm" || zone === "thigh", id = ZONES.indexOf(zone);
    // Legs loosen slowly toward the ankle. Everything else fades within a hand's width.
    const reach = zone === "thigh" ? 0.2 : 0.085;
    return Float32Array.from({ length: n }, (_, v) => {
      if (onLimb ? limb[v] !== id : limb[v] === ZONES.indexOf("upperarm")) return 0;
      const d = (template.positions[v * 3 + 1] - y) / reach;
      return Math.exp(-0.5 * d * d);
    });
  });
  const total = Float32Array.from({ length: n }, (_, v) => Math.max(1, weight.reduce((s, w) => s + w[v], 0)));
  const out = new Float32Array(frames * n);
  zones.forEach((zone, k) => {
    const g = seen(girths[zone], zone, template.kind), cm = size.girths[zone]!, w = weight[k];
    for (let f = 0; f < frames; f++) {
      const s = Math.max(0, girthStrain(g[Math.min(f, g.length - 1)], cm));
      if (s) for (let v = 0; v < n; v++) out[f * n + v] += (s * w[v]) / total[v];
    }
  });
  return out;
}
