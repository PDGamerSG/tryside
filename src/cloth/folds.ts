import type { Fabric, GarmentTemplate } from "@/contracts";
import { refine, spread, type Refined } from "./refine";

/** How far a fold may stand off the simulated sheet and sink into it, metres. */
const OUT = 0.016, IN = 0.007;

export interface FoldInput { template: GarmentTemplate; rest: Float64Array; fabric: Fabric; positions: Float32Array; frames: number }

/**
 * Adds the folds that the test's own mesh is too coarse to hold. The cloth is refined, and every
 * thread of the finer mesh asks for its true length. Where the body has pushed the cloth together,
 * there is more thread than room, and it buckles outwards, the way real cloth does.
 *
 * After Müller and Chentanez, "Wrinkle Meshes", SCA 2010.
 */
export function addFolds({ template, rest, fabric, positions, frames }: FoldInput, mesh: Refined = refine(template.positions.length / 3, template.triangles)) {
  const n = mesh.count, coarse = mesh.coarse, edges = mesh.edges, m = edges.length / 2;
  // The test keeps its edges in its own order.
  const byEnds = new Map<number, number>();
  for (let e = 0; e < template.edges.length; e += 2) {
    const a = template.edges[e], b = template.edges[e + 1];
    byEnds.set(Math.min(a, b) * coarse + Math.max(a, b), rest[e / 2]);
  }
  const parent = Float32Array.from({ length: mesh.between.length / 2 }, (_, e) => byEnds.get(mesh.between[e * 2] * coarse + mesh.between[e * 2 + 1]) ?? 0);
  const length = Float32Array.from({ length: m }, (_, e) => parent[mesh.along[e]] / 2);

  // Pairs of triangles across an edge resist being folded shut. Stiff cloth makes few wide folds, thin cloth many small ones.
  const tips = new Map<number, number[]>();
  const tri = mesh.triangles;
  for (let t = 0; t < tri.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const a = tri[t + k], b = tri[t + ((k + 1) % 3)], id = Math.min(a, b) * n + Math.max(a, b);
      (tips.get(id) ?? tips.set(id, []).get(id)!).push(tri[t + ((k + 2) % 3)]);
    }
  const pairs: number[] = [];
  for (const p of tips.values()) if (p.length === 2) pairs.push(p[0], p[1]);
  const bend = Uint32Array.from(pairs), bendCount = bend.length / 2, bendRest = new Float32Array(bendCount);

  const base = new Float32Array(n * 3), normal = new Float32Array(n * 3), before = new Float32Array(n * 3), x = new Float32Array(n * 3);
  const lift = new Float32Array(n * 3), out = new Float32Array(frames * n * 3);
  const rounds = 10, stiff = 0.08 + 0.5 * fabric.bend;
  // Perfectly even cloth would not know which way to buckle.
  const seed = (v: number) => { const s = Math.sin(v * 127.1) * 43758.5453; return (s - Math.floor(s) - 0.5) * 0.0008; };

  for (let f = 0; f < frames; f++) {
    spread(mesh, positions, 3, base, f * coarse * 3);
    before.set(normal);
    normals(base, tri, normal);
    for (let v = 0; v < n; v++) {
      const i = v * 3, nx = normal[i], ny = normal[i + 1], nz = normal[i + 2];
      if (f === 0) { const s = seed(v); lift[i] = nx * s; lift[i + 1] = ny * s; lift[i + 2] = nz * s; }
      else {
        const h = lift[i] * before[i] + lift[i + 1] * before[i + 1] + lift[i + 2] * before[i + 2];
        lift[i] = nx * h; lift[i + 1] = ny * h; lift[i + 2] = nz * h;
      }
      x[i] = base[i] + lift[i]; x[i + 1] = base[i + 1] + lift[i + 1]; x[i + 2] = base[i + 2] + lift[i + 2];
    }
    // Bending is measured against the smooth sheet, so the body's own curves do not count as folds.
    for (let b = 0; b < bendCount; b++) {
      const p = bend[b * 2] * 3, q = bend[b * 2 + 1] * 3;
      bendRest[b] = Math.hypot(base[p] - base[q], base[p + 1] - base[q + 1], base[p + 2] - base[q + 2]);
    }
    const passes = f === 0 ? rounds * 6 : rounds;
    for (let r = 0; r < passes; r++) {
      for (let k = 0; k < m; k++) {
        const e = r & 1 ? m - 1 - k : k, a = edges[e * 2] * 3, b = edges[e * 2 + 1] * 3;
        const dx = x[a] - x[b], dy = x[a + 1] - x[b + 1], dz = x[a + 2] - x[b + 2], l = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (l < 1e-7) continue;
        const c = l - length[e], s = ((c > 0 ? 0.25 : 0.45) * c) / l;
        x[a] -= dx * s; x[a + 1] -= dy * s; x[a + 2] -= dz * s;
        x[b] += dx * s; x[b + 1] += dy * s; x[b + 2] += dz * s;
      }
      for (let b = 0; b < bendCount; b++) {
        const p = bend[b * 2] * 3, q = bend[b * 2 + 1] * 3;
        const dx = x[p] - x[q], dy = x[p + 1] - x[q + 1], dz = x[p + 2] - x[q + 2], l = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (l >= bendRest[b] || l < 1e-7) continue;
        const s = (0.5 * stiff * (l - bendRest[b])) / l;
        x[p] -= dx * s; x[p + 1] -= dy * s; x[p + 2] -= dz * s;
        x[q] += dx * s; x[q + 1] += dy * s; x[q + 2] += dz * s;
      }
      for (let v = 0; v < n; v++) {
        const i = v * 3, nx = normal[i], ny = normal[i + 1], nz = normal[i + 2];
        const dx = x[i] - base[i], dy = x[i + 1] - base[i + 1], dz = x[i + 2] - base[i + 2];
        let h = dx * nx + dy * ny + dz * nz;
        const keep = mesh.rim[v] ? 0.3 : 0.85, tx = (dx - h * nx) * keep, ty = (dy - h * ny) * keep, tz = (dz - h * nz) * keep;
        h = Math.min(OUT, Math.max(-IN, h));
        x[i] = base[i] + tx + nx * h; x[i + 1] = base[i + 1] + ty + ny * h; x[i + 2] = base[i + 2] + tz + nz * h;
      }
    }
    for (let i = 0; i < n * 3; i++) lift[i] = x[i] - base[i];
    out.set(x, f * n * 3);
  }
  return { mesh, positions: out };
}

function normals(p: Float32Array, tri: Uint32Array, out: Float32Array) {
  out.fill(0);
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t] * 3, b = tri[t + 1] * 3, c = tri[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) { out[i] += nx; out[i + 1] += ny; out[i + 2] += nz; }
  }
  for (let i = 0; i < out.length; i += 3) {
    const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1;
    out[i] /= l; out[i + 1] /= l; out[i + 2] /= l;
  }
}
