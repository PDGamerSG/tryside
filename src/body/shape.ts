import { ZONES, type BodyMeasurements, type BodySex, type Zone } from "@/contracts";

interface Tape { normal: number[]; a: number[]; b: number[]; t: number[]; girthCm: number; y: number }

export interface Collider {
  sex: BodySex;
  heightCm: number;
  bones: string[];
  positions: number[];
  triangles: number[];
  skinIndex: number[];
  skinWeight: number[];
  morphs: Record<string, number[]>;
  tapes: Record<Zone, Tape>;
}

export interface BodyShape {
  sex: BodySex;
  /** Uniform scale that takes the neutral body to the shopper's height. */
  scale: number;
  /** Morph name to weight, for both the solver and the rendered model. */
  morphs: Record<string, number>;
  /** Girths the shaped body really has, centimetres. */
  girths: Record<Zone, number>;
  /** Zones the shopper did not give, filled in from typical proportions. */
  estimated: Zone[];
  /** Largest gap between a requested and an achieved girth, centimetres. */
  errorCm: number;
}

/**
 * Typical proportions for zones people rarely measure, as a share of one they do. Rough
 * population averages, used so an unmeasured arm or thigh suits the rest of the body.
 */
const TYPICAL: Record<BodySex, Partial<Record<Zone, [Zone, number]>>> = {
  f: { upperarm: ["bust", 0.3], thigh: ["hip", 0.585] },
  m: { upperarm: ["bust", 0.32], thigh: ["hip", 0.585] },
};

const LIMIT_UP = 2, LIMIT_DOWN = 1.3;

function hull(points: [number, number][]): number {
  const p = points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: [number, number][]) => {
    const out: [number, number][] = [];
    for (const q of list) {
      while (out.length > 1) {
        const [a, b] = [out[out.length - 2], out[out.length - 1]];
        if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(q);
    }
    return out;
  };
  const h = [...half(p).slice(0, -1), ...half([...p].reverse()).slice(0, -1)];
  return h.reduce((sum, q, i) => sum + Math.hypot(q[0] - h[(i + 1) % h.length][0], q[1] - h[(i + 1) % h.length][1]), 0);
}

/** Each body vertex by the bone that moves it most: 1 upper arm, 2 forearm or hand, 0 anything else. */
export function armParts(collider: Collider): Uint8Array {
  return Uint8Array.from({ length: collider.positions.length / 3 }, (_, v) => {
    let best = 0;
    for (let k = 1; k < 4; k++) if (collider.skinWeight[v * 4 + k] > collider.skinWeight[v * 4 + best]) best = k;
    const bone = collider.bones[collider.skinIndex[v * 4 + best]];
    return /ForeArm|Hand/.test(bone) ? 2 : /Arm/.test(bone) ? 1 : 0;
  });
}

/** Length of a tape pulled around the body, centimetres. A tape bridges hollows. */
export function tapeGirth(positions: ArrayLike<number>, tape: Tape, offset = 0): number {
  const [nx, ny, nz] = tape.normal;
  const u = Math.abs(ny) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const d = u[0] * nx + u[1] * ny + u[2] * nz;
  const e = [u[0] - d * nx, u[1] - d * ny, u[2] - d * nz];
  const l = Math.hypot(e[0], e[1], e[2]);
  const a = e.map((x) => x / l);
  const b = [ny * a[2] - nz * a[1], nz * a[0] - nx * a[2], nx * a[1] - ny * a[0]];
  const pts = tape.a.map((i, k): [number, number] => {
    const j = tape.b[k], t = tape.t[k];
    const q = [0, 1, 2].map((c) => positions[offset + i * 3 + c] * (1 - t) + positions[offset + j * 3 + c] * t);
    return [q[0] * a[0] + q[1] * a[1] + q[2] * a[2], q[0] * b[0] + q[1] * b[1] + q[2] * b[2]];
  });
  return hull(pts) * 100;
}

export function morphed(collider: Collider, weights: Record<string, number>): Float32Array {
  const out = Float32Array.from(collider.positions);
  for (const [name, w] of Object.entries(weights)) {
    const d = collider.morphs[name];
    if (!d || !w) continue;
    for (let i = 0; i < out.length; i++) out[i] += d[i] * w;
  }
  return out;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Finds the morph weights that give the neutral body the shopper's own tape measurements. */
export function shapeBody(collider: Collider, body: BodyMeasurements): BodyShape {
  const scale = body.heightCm / collider.heightCm;
  const given = ZONES.filter((z) => body.girths[z] !== undefined);
  const typical = Object.fromEntries(Object.entries(TYPICAL[body.sex]).flatMap(([z, [from, share]]) =>
    body.girths[z as Zone] === undefined && body.girths[from] !== undefined ? [[z, body.girths[from]! * share]] : []));
  const target: Partial<Record<Zone, number>> = { ...typical, ...body.girths };
  const aimed = ZONES.filter((z) => target[z] !== undefined);
  const wanted = (z: Zone) => target[z]! / scale;

  // Overall build first, so a larger body is larger all over and not only where it was measured.
  const mean = given.length ? given.reduce((s, z) => s + wanted(z) / collider.tapes[z].girthCm - 1, 0) / given.length : 0;
  const build = clamp(mean > 0 ? mean / 0.09 : mean / 0.05, -1, 1.6);
  const x: Record<string, number> = { build };
  for (const z of ZONES) x[z] = 0;

  const toWeights = () => {
    const w: Record<string, number> = { heavier: Math.max(0, x.build), lighter: Math.max(0, -x.build) };
    for (const z of ZONES) {
      w[`${z}_up`] = Math.max(0, x[z]);
      w[`${z}_down`] = Math.max(0, -x[z]);
    }
    return w;
  };
  const measure = () => {
    const p = morphed(collider, toWeights());
    return Object.fromEntries(ZONES.map((z) => [z, tapeGirth(p, collider.tapes[z])])) as Record<Zone, number>;
  };

  // Each tape morph mostly moves its own zone, so a few damped sweeps are enough.
  let now = measure();
  for (let pass = 0; pass < 14; pass++) {
    for (const z of aimed) {
      const gap = wanted(z) - now[z];
      const reach = Math.abs(tapeGirth(morphed(collider, { [`${z}_${gap > 0 ? "up" : "down"}`]: 1 }), collider.tapes[z]) - collider.tapes[z].girthCm) || 1;
      x[z] = clamp(x[z] + (0.85 * gap) / reach, -LIMIT_DOWN, LIMIT_UP);
    }
    now = measure();
    if (aimed.every((z) => Math.abs(wanted(z) - now[z]) < 0.1)) break;
  }

  const girths = Object.fromEntries(ZONES.map((z) => [z, now[z] * scale])) as Record<Zone, number>;
  return {
    sex: collider.sex,
    scale,
    morphs: toWeights(),
    girths,
    estimated: ZONES.filter((z) => body.girths[z] === undefined),
    errorCm: given.reduce((m, z) => Math.max(m, Math.abs(girths[z] - body.girths[z]!)), 0),
  };
}
