import { ZONES, type GarmentTemplate, type ZoneStrain } from "../contracts";
import type { RestShape } from "./rest";

const RINGS_PER_ZONE = 8;
const UPPERARM = ZONES.indexOf("upperarm");
const THIGH = ZONES.indexOf("thigh");

/**
 * Closed loops drawn around the garment, several per zone. Comparing a loop's length with its
 * length at rest answers "is it too tight here" for the whole girth at once, so one snagged or
 * badly shaped triangle cannot decide the result.
 */
export class RingMeter {
  /** ZONES index per ring. */
  readonly zone: number[] = [];
  /** Rest length per ring, metres. */
  readonly restLength: number[] = [];
  /** Per segment: four vertex offsets and two blend factors, points on two edges of a triangle. */
  private readonly corner: Int32Array;
  private readonly blend: Float64Array;
  private readonly start: Int32Array;

  constructor(template: GarmentTemplate, rest: RestShape) {
    const { positions: p, edges, edgeZone } = template;
    const n = p.length / 3;
    const key = (a: number, b: number) => (a < b ? a * n + b : b * n + a);
    const edgeOf = new Map<number, number>();
    for (let e = 0; e < edgeZone.length; e++) edgeOf.set(key(edges[e * 2], edges[e * 2 + 1]), e);

    const corner: number[] = [];
    const blend: number[] = [];
    const start: number[] = [0];

    const addRings = (zone: number, side: number, axis: number[]) => {
      const belongs = (v: number) => side === 0 || Math.sign(p[v * 3]) === side;
      let low = Infinity, high = -Infinity;
      const height = new Float64Array(n);
      for (let v = 0; v < n; v++) height[v] = p[v * 3] * axis[0] + p[v * 3 + 1] * axis[1] + p[v * 3 + 2] * axis[2];
      for (let e = 0; e < edgeZone.length; e++) {
        if (edgeZone[e] !== zone || !belongs(edges[e * 2])) continue;
        for (const v of [edges[e * 2], edges[e * 2 + 1]]) {
          low = Math.min(low, height[v]);
          high = Math.max(high, height[v]);
        }
      }
      if (!(high > low)) return;
      for (let r = 0; r < RINGS_PER_ZONE; r++) {
        // The odd offset keeps a cut from passing exactly through a row of vertices.
        this.cut(low + ((high - low) * (r + 0.5137)) / RINGS_PER_ZONE, height, zone, side, template, rest, edgeOf, key, corner, blend, start);
      }
    };

    for (let z = 0; z < ZONES.length; z++) {
      if (!edgeZone.includes(z)) continue;
      const limb = z === UPPERARM || z === THIGH;
      if (!limb) {
        addRings(z, 0, [0, 1, 0]);
        continue;
      }
      const before = this.zone.length;
      for (const side of [-1, 1]) addRings(z, side, limbAxis(template, rest, z, side));
      // A single tube labelled as a limb straddles the centre line, so it has no left or right.
      if (this.zone.length === before) addRings(z, 0, limbAxis(template, rest, z, 0));
    }
    this.corner = Int32Array.from(corner);
    this.blend = Float64Array.from(blend);
    this.start = Int32Array.from(start);
  }

  private cut(
    level: number, height: Float64Array, zone: number, side: number,
    template: GarmentTemplate, rest: RestShape, edgeOf: Map<number, number>, key: (a: number, b: number) => number,
    corner: number[], blend: number[], start: number[],
  ): void {
    const { triangles, positions: p, edgeZone } = template;
    interface Segment { edges: [number, number]; corner: number[]; blend: number[]; length: number; inZone: number; side: number }
    const segments: Segment[] = [];
    const touching = new Map<number, number[]>();
    for (let t = 0; t < triangles.length; t += 3) {
      const v = [triangles[t], triangles[t + 1], triangles[t + 2]];
      const above = v.map((i) => height[i] > level);
      if (above[0] === above[1] && above[1] === above[2]) continue;
      // The vertex alone on its side of the cut is shared by both crossed edges.
      const k = above[0] === above[1] ? 2 : above[0] === above[2] ? 1 : 0;
      const tip = v[k], a = v[(k + 1) % 3], b = v[(k + 2) % 3];
      const ea = edgeOf.get(key(tip, a)), eb = edgeOf.get(key(tip, b)), base = edgeOf.get(key(a, b));
      if (ea === undefined || eb === undefined || base === undefined) continue;
      const sa = (level - height[tip]) / (height[a] - height[tip]);
      const sb = (level - height[tip]) / (height[b] - height[tip]);
      const la = rest.length[ea], lb = rest.length[eb], lc = rest.length[base];
      const cos = Math.min(1, Math.max(-1, (la * la + lb * lb - lc * lc) / (2 * la * lb)));
      const qa = la * sa, qb = lb * sb;
      const id = segments.length;
      segments.push({
        edges: [ea, eb], corner: [tip * 3, a * 3, tip * 3, b * 3], blend: [sa, sb],
        length: Math.sqrt(Math.max(0, qa * qa + qb * qb - 2 * qa * qb * cos)),
        inZone: (Number(edgeZone[ea] === zone) + Number(edgeZone[eb] === zone)) / 2,
        side: Math.sign(p[tip * 3]),
      });
      for (const e of [ea, eb]) touching.set(e, [...(touching.get(e) ?? []), id]);
    }
    const seen = new Uint8Array(segments.length);
    for (let s = 0; s < segments.length; s++) {
      if (seen[s]) continue;
      const loop: number[] = [];
      const stack = [s];
      seen[s] = 1;
      let closed = true;
      while (stack.length) {
        const i = stack.pop()!;
        loop.push(i);
        for (const e of segments[i].edges) {
          const pair = touching.get(e)!;
          if (pair.length !== 2) closed = false;
          for (const j of pair) {
            if (seen[j]) continue;
            seen[j] = 1;
            stack.push(j);
          }
        }
      }
      const share = loop.reduce((sum, i) => sum + segments[i].inZone, 0) / loop.length;
      const onSide = side === 0 || loop.every((i) => segments[i].side === side);
      const length = loop.reduce((sum, i) => sum + segments[i].length, 0);
      if (!closed || share < 0.9 || !onSide || length < 0.1) continue;
      for (const i of loop) {
        corner.push(...segments[i].corner);
        blend.push(...segments[i].blend);
      }
      start.push(blend.length / 2);
      this.zone.push(zone);
      this.restLength.push(length);
    }
  }

  get count(): number {
    return this.zone.length;
  }

  /** Writes the strain of every ring, zero when slack. */
  measure(x: Float64Array, out: Float64Array, offset: number): void {
    const { corner, blend, start } = this;
    for (let r = 0; r < this.zone.length; r++) {
      let length = 0;
      for (let s = start[r]; s < start[r + 1]; s++) {
        const a = corner[s * 4], b = corner[s * 4 + 1], c = corner[s * 4 + 2], d = corner[s * 4 + 3];
        const f = blend[s * 2], g = blend[s * 2 + 1];
        const dx = x[a] + (x[b] - x[a]) * f - x[c] - (x[d] - x[c]) * g;
        const dy = x[a + 1] + (x[b + 1] - x[a + 1]) * f - x[c + 1] - (x[d + 1] - x[c + 1]) * g;
        const dz = x[a + 2] + (x[b + 2] - x[a + 2]) * f - x[c + 2] - (x[d + 2] - x[c + 2]) * g;
        length += Math.sqrt(dx * dx + dy * dy + dz * dz);
      }
      out[offset + r] = Math.max(0, length / this.restLength[r] - 1);
    }
  }
}

/** Lengthwise direction of a sleeve or trouser leg: the common direction of its lengthwise edges. */
function limbAxis(template: GarmentTemplate, rest: RestShape, zone: number, side: number): number[] {
  const { positions: p, edges, edgeZone } = template;
  const m = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let e = 0; e < edgeZone.length; e++) {
    const a = edges[e * 2] * 3, b = edges[e * 2 + 1] * 3;
    if (edgeZone[e] !== zone || rest.girthShare[e] > 0.3 || (side !== 0 && Math.sign(p[a]) !== side)) continue;
    const d = [p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]];
    const l2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2] || 1;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i * 3 + j] += (d[i] * d[j]) / l2;
  }
  let axis = [side * 0.3, 1, 0.01];
  for (let k = 0; k < 50; k++) {
    const next = [0, 1, 2].map((i) => m[i * 3] * axis[0] + m[i * 3 + 1] * axis[1] + m[i * 3 + 2] * axis[2]);
    const l = Math.hypot(next[0], next[1], next[2]);
    if (l < 1e-9) return [0, 1, 0];
    axis = next.map((c) => c / l);
  }
  return axis;
}

/** Worst ring per zone, after a short median over time so that a one-frame flicker is ignored. */
export function summariseRings(
  meter: RingMeter, strain: Float64Array, frames: number,
): { zones: ZoneStrain[]; worstFrame: number } {
  const rings = meter.count;
  const worst = new Map<number, ZoneStrain>();
  const window: number[] = [];
  for (let r = 0; r < rings; r++) {
    const z = meter.zone[r];
    const entry = worst.get(z) ?? { zone: ZONES[z], peak: 0, frame: 0 };
    worst.set(z, entry);
    for (let f = 0; f < frames; f++) {
      window.length = 0;
      const reach = Math.min(2, f, frames - 1 - f);
      for (let k = f - reach; k <= f + reach; k++) window.push(strain[k * rings + r]);
      window.sort((a, b) => a - b);
      const value = window[reach];
      if (value > entry.peak) {
        entry.peak = value;
        entry.frame = f;
      }
    }
  }
  const zones = [...worst.entries()].sort((a, b) => a[0] - b[0]).map(([, entry]) => entry);
  const top = zones.reduce<ZoneStrain | null>((best, z) => (!best || z.peak > best.peak ? z : best), null);
  return { zones, worstFrame: top?.frame ?? 0 };
}
