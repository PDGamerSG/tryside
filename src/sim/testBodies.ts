import type { BodyMotion, GarmentKind, GarmentSize, GarmentTemplate, Zone } from "../contracts";
import { ZONES } from "../contracts";

/** Synthetic bodies and tubes with known answers. Used by tests only. */

export interface TubeOptions {
  /** Radius of the template, metres. */
  radius: number;
  top?: number;
  height?: number;
  around?: number;
  rows?: number;
  zone?: Zone;
  /** Overrides `zone` by height fraction, 0 at the hem and 1 at the top. */
  zoneAt?: (fraction: number) => Zone;
  hold?: number;
  kind?: GarmentKind;
}

export function tubeTemplate(options: TubeOptions): GarmentTemplate {
  const { radius, top = 1.2, height = 0.6, around = 60, rows = 30, zone = "hip", hold = 1, kind = "trousers" } = options;
  const zoneAt = options.zoneAt ?? (() => zone);
  const positions: number[] = [];
  const uvs: number[] = [];
  const holds: number[] = [];
  for (let r = 0; r <= rows; r++) {
    for (let a = 0; a < around; a++) {
      const angle = (a / around) * Math.PI * 2;
      positions.push(radius * Math.sin(angle), top - height * (1 - r / rows), radius * Math.cos(angle));
      uvs.push(a / around, r / rows);
      holds.push(r === rows ? hold : 0);
    }
  }
  const at = (r: number, a: number) => r * around + (a % around);
  const triangles: number[] = [];
  const edges: number[] = [];
  const edgeDu: number[] = [];
  const edgeDv: number[] = [];
  const edgeZone: number[] = [];
  const du = (2 * Math.PI * radius) / around;
  const dv = height / rows;
  const edge = (a: number, b: number, u: number, v: number, fraction: number) => {
    edges.push(a, b);
    edgeDu.push(u);
    edgeDv.push(v);
    edgeZone.push(ZONES.indexOf(zoneAt(fraction)));
  };
  for (let r = 0; r <= rows; r++) {
    for (let a = 0; a < around; a++) {
      edge(at(r, a), at(r, a + 1), du, 0, r / rows);
      if (r === rows) continue;
      edge(at(r, a), at(r + 1, a), 0, dv, r / rows);
      const odd = (r + a) % 2 === 1;
      if (odd) edge(at(r, a + 1), at(r + 1, a), du, dv, r / rows);
      else edge(at(r, a), at(r + 1, a + 1), du, dv, r / rows);
      const p = at(r, a), q = at(r, a + 1), s = at(r + 1, a), t = at(r + 1, a + 1);
      if (odd) triangles.push(p, q, s, q, t, s);
      else triangles.push(p, q, t, p, t, s);
    }
  }
  const girth = 2 * Math.PI * radius * 100;
  return {
    id: "tube", kind, sex: "f", positions, uvs, triangles, edges, edgeDu, edgeDv, edgeZone,
    hold: holds,
    hem: Array.from({ length: around }, (_, a) => a),
    templateGirths: Object.fromEntries(ZONES.map((z) => [z, girth])),
    templateLengthCm: height * 100,
    skinIndex: [], skinWeight: [], bones: [],
  };
}

export function sizeOf(label: string, girthCm: number, lengthCm?: number): GarmentSize {
  return { label, girths: Object.fromEntries(ZONES.map((z) => [z, girthCm])), lengthCm };
}

export type Point = [number, number, number];

export interface BodyShape {
  bottom?: number;
  top?: number;
  /** Distance between body vertices, metres. */
  spacing?: number;
  /** Largest radius, used only to choose how many vertices go around. */
  radius: number;
  /** Surface position for an angle, a height and a frame. */
  surface: (angle: number, y: number, frame: number) => Point;
}

/** Samples a tube-like surface over time and carries the template along with `carry`. */
export function makeMotion(
  shape: BodyShape, template: GarmentTemplate, frames: number,
  carry: (p: Point, frame: number) => Point = (p) => p,
): BodyMotion {
  const { bottom = 0, top = 1.6, spacing = 0.025, radius, surface } = shape;
  const around = Math.round((2 * Math.PI * radius) / spacing);
  const rows = Math.round((top - bottom) / spacing);
  const count = around * (rows + 1);
  const bodyPositions = new Float32Array(frames * count * 3);
  const bodyNormals = new Float32Array(frames * count * 3);
  const n = template.positions.length;
  const garmentTargets = new Float32Array(frames * n);
  const h = 1e-4;
  for (let f = 0; f < frames; f++) {
    let o = f * count * 3;
    for (let r = 0; r <= rows; r++) {
      const y = bottom + ((top - bottom) * r) / rows;
      for (let a = 0; a < around; a++) {
        const angle = ((a + (r % 2) / 2) / around) * Math.PI * 2;
        const p = surface(angle, y, f);
        const pa = surface(angle + h, y, f);
        const py = surface(angle, y + h, f);
        const u = [pa[0] - p[0], pa[1] - p[1], pa[2] - p[2]];
        const v = [py[0] - p[0], py[1] - p[1], py[2] - p[2]];
        const m = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const l = Math.hypot(m[0], m[1], m[2]);
        for (let k = 0; k < 3; k++) {
          bodyPositions[o + k] = p[k];
          bodyNormals[o + k] = m[k] / l;
        }
        o += 3;
      }
    }
    for (let i = 0; i < n; i += 3) {
      const p = carry([template.positions[i], template.positions[i + 1], template.positions[i + 2]], f);
      garmentTargets.set(p, f * n + i);
    }
  }
  return { move: "walk", fps: 30, frames, bodyVertexCount: count, bodyPositions, bodyNormals, garmentTargets };
}

export function cylinderMotion(
  template: GarmentTemplate, frames: number, radiusAt: (frame: number, y: number, angle: number) => number, maxRadius = 0.18,
): BodyMotion {
  return makeMotion(
    {
      radius: maxRadius,
      surface: (angle, y, f) => {
        const r = radiusAt(f, y, angle);
        return [r * Math.sin(angle), y, r * Math.cos(angle)];
      },
    },
    template,
    frames,
  );
}

/** Rotates everything below `pivotY` about the x axis, spread over a soft band like a real hip. */
export function bendBelow(p: Point, pivotY: number, radians: number, band = 0.1): Point {
  const w = Math.min(1, Math.max(0, (pivotY + band - p[1]) / (2 * band)));
  const angle = -radians * w * w * (3 - 2 * w);
  const y = p[1] - pivotY, z = p[2];
  const c = Math.cos(angle), s = Math.sin(angle);
  return [p[0], pivotY + y * c - z * s, y * s + z * c];
}
