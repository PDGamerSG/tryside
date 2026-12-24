import type { BodyMotion, GarmentTemplate, Move } from "@/contracts";
import type { Clip } from "./glb";
import { armParts, morphed, type BodyShape, type Collider } from "./shape";

export function skin(out: Float32Array, o: number, rest: Float32Array, index: ArrayLike<number>, weight: ArrayLike<number>, m: Float32Array, mo: number, scale: number) {
  for (let v = 0; v < rest.length / 3; v++) {
    const x = rest[v * 3], y = rest[v * 3 + 1], z = rest[v * 3 + 2];
    let a = 0, b = 0, c = 0;
    for (let k = 0; k < 4; k++) {
      const w = weight[v * 4 + k];
      if (!w) continue;
      const i = mo + index[v * 4 + k] * 16;
      a += w * (m[i] * x + m[i + 4] * y + m[i + 8] * z + m[i + 12]);
      b += w * (m[i + 1] * x + m[i + 5] * y + m[i + 9] * z + m[i + 13]);
      c += w * (m[i + 2] * x + m[i + 6] * y + m[i + 10] * z + m[i + 14]);
    }
    out[o + v * 3] = a * scale;
    out[o + v * 3 + 1] = b * scale;
    out[o + v * 3 + 2] = c * scale;
  }
}

export function normals(out: Float32Array, o: number, p: Float32Array, tris: ArrayLike<number>, count: number) {
  for (let t = 0; t < tris.length; t += 3) {
    const a = o + tris[t] * 3, b = o + tris[t + 1] * 3, c = o + tris[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) { out[i] += nx; out[i + 1] += ny; out[i + 2] += nz; }
  }
  for (let v = 0; v < count; v++) {
    const i = o + v * 3, l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1;
    out[i] /= l; out[i + 1] /= l; out[i + 2] /= l;
  }
}

/** Moves the template from the neutral body onto the shaped one, by following nearby skin. */
export function drapeTemplate(collider: Collider, shaped: Float32Array, template: GarmentTemplate): Float32Array {
  const base = collider.positions, n = base.length / 3;
  const out = Float32Array.from(template.positions);
  for (let v = 0; v < out.length; v += 3) {
    const best = [Infinity, Infinity, Infinity, Infinity], who = [0, 0, 0, 0];
    for (let i = 0; i < n; i++) {
      const dx = base[i * 3] - template.positions[v], dy = base[i * 3 + 1] - template.positions[v + 1], dz = base[i * 3 + 2] - template.positions[v + 2];
      const d = dx * dx + dy * dy + dz * dz;
      if (d >= best[3]) continue;
      let k = 3;
      while (k > 0 && best[k - 1] > d) { best[k] = best[k - 1]; who[k] = who[k - 1]; k--; }
      best[k] = d; who[k] = i;
    }
    let sum = 0;
    const move = [0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const w = 1 / (best[k] + 1e-6);
      sum += w;
      for (let c = 0; c < 3; c++) move[c] += w * (shaped[who[k] * 3 + c] - base[who[k] * 3 + c]);
    }
    for (let c = 0; c < 3; c++) out[v + c] += move[c] / sum;
  }
  return out;
}

/** The shaped body's skin in every frame, without cloth or directions. */
export function moveBody(collider: Collider, shape: BodyShape, rest: Float32Array, clip: Clip): Pick<BodyMotion, "frames" | "bodyVertexCount" | "bodyPositions"> {
  const bones = clip.matrices.length / clip.frames / 16, bodyPositions = new Float32Array(clip.frames * rest.length);
  for (let f = 0; f < clip.frames; f++) skin(bodyPositions, f * rest.length, rest, collider.skinIndex, collider.skinWeight, clip.matrices, f * bones * 16, shape.scale);
  return { frames: clip.frames, bodyVertexCount: rest.length / 3, bodyPositions };
}

export function buildMotion(collider: Collider, shape: BodyShape, clip: Clip, template: GarmentTemplate): BodyMotion {
  const rest = morphed(collider, shape.morphs);
  const cloth = drapeTemplate(collider, rest, template);
  const count = rest.length / 3, bones = clip.matrices.length / clip.frames / 16;
  const arms = armParts(collider);
  const { bodyPositions } = moveBody(collider, shape, rest, clip);
  const bodyNormals = new Float32Array(clip.frames * rest.length);
  const garmentTargets = new Float32Array(clip.frames * cloth.length);
  for (let f = 0; f < clip.frames; f++) {
    const m = f * bones * 16;
    normals(bodyNormals, f * rest.length, bodyPositions, collider.triangles, count);
    skin(garmentTargets, f * cloth.length, cloth, template.skinIndex, template.skinWeight, clip.matrices, m, shape.scale);
  }
  return { move: clip.name as Move, fps: clip.fps, frames: clip.frames, bodyVertexCount: count, arms, bodyPositions, bodyNormals, garmentTargets };
}
