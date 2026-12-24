import type { BodySex, Garment } from "@/contracts";
import { asset } from "@/lib/asset";

/**
 * A modelled garment pinned to the test's plain sheet of cloth, made by tools/blender/build_wear.py.
 * A point is a place on the garment. Corners are what gets drawn: a point has one for each side of a cut in the picture.
 */
export interface Wear {
  id: string;
  /** Three sheet vertices per point, and the shares of the second and third. */
  on: Uint32Array;
  share: Float32Array;
  /** Metres off the sheet: along the triangle's first side, across it, and outwards. */
  off: Float32Array;
  /** Point behind each corner. */
  at: Uint16Array;
  uv: Float32Array;
  index: Uint16Array;
}

const NAMES: Record<string, string> = {
  "trousers-f": "jean-f", "trousers-slim-f": "slim-jean-f", "shirt-f": "shirt-f", "tee-f": "tee-f", "dress-f": "dress-f",
  "trousers-m": "trouser-m", "shirt-m": "shirt-m", "tee-m": "tee-m",
};

export const wearId = (g: Pick<Garment, "kind" | "cut">, sex: BodySex) => NAMES[`${g.kind}${g.cut ? `-${g.cut}` : ""}-${sex}`];
export const wearFile = (id: string) => asset(`/wear/${id}.bin`);
export const wearPicture = (id: string, part: "color" | "relief") => asset(`/wear/${id}-${part}.webp`);
/** Garments with a picture of their colour. The dress is one plain satin, so it needs none. */
export const HAS_COLOR = new Set(["jean-f", "slim-jean-f", "shirt-f", "tee-f", "trouser-m", "shirt-m", "tee-m"]);
/** Garments whose folds come as a picture as well as in the mesh. */
export const HAS_RELIEF = new Set(["jean-f", "slim-jean-f", "shirt-f", "tee-f", "shirt-m", "tee-m"]);

export function readWear(buffer: ArrayBuffer, triangles: ArrayLike<number>): Wear {
  const size = new DataView(buffer).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size))) as { id: string; points: number; corners: number; indices: number };
  let o = 4 + size;
  const take = (n: number) => { const a = new Uint16Array(buffer, o, n); o += n * 2; return a; };
  const { points: p, corners: c } = head, tri = take(p), share = Float32Array.from(take(p * 2), (x) => x / 65535);
  const off = Float32Array.from(new Int16Array(buffer, o, p * 3), (x) => x / 1e5);
  o += p * 6;
  const at = take(c), uv = Float32Array.from(take(c * 2), (x) => x / 65535), index = take(head.indices);
  const on = new Uint32Array(p * 3);
  for (let i = 0; i < p; i++) for (let k = 0; k < 3; k++) on[i * 3 + k] = triangles[tri[i] * 3 + k];
  return { id: head.id, on, share, off, at, uv, index };
}

/** Puts every point of the garment where the sheet, with its own normals, now holds it. */
export function follow(w: Wear, p: Float32Array, n: Float32Array, out: Float32Array) {
  const { on, share, off } = w;
  for (let i = 0; i < out.length; i += 3) {
    const a = on[i] * 3, b = on[i + 1] * 3, c = on[i + 2] * 3, k = i / 3, s = share[k * 2], r = share[k * 2 + 1], q = 1 - s - r;
    let nx = n[a] * q + n[b] * s + n[c] * r, ny = n[a + 1] * q + n[b + 1] * s + n[c + 1] * r, nz = n[a + 2] * q + n[b + 2] * s + n[c + 2] * r;
    let l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
    nx *= l; ny *= l; nz *= l;
    const h = off[i + 2];
    let x = p[a] * q + p[b] * s + p[c] * r + nx * h, y = p[a + 1] * q + p[b + 1] * s + p[c + 1] * r + ny * h, z = p[a + 2] * q + p[b + 2] * s + p[c + 2] * r + nz * h;
    const t = off[i], u = off[i + 1];
    if (t !== 0 || u !== 0) {
      let ex = p[b] - p[a], ey = p[b + 1] - p[a + 1], ez = p[b + 2] - p[a + 2];
      const d = ex * nx + ey * ny + ez * nz;
      ex -= nx * d; ey -= ny * d; ez -= nz * d;
      l = 1 / (Math.sqrt(ex * ex + ey * ey + ez * ez) || 1);
      ex *= l; ey *= l; ez *= l;
      x += ex * t + (ny * ez - nz * ey) * u;
      y += ey * t + (nz * ex - nx * ez) * u;
      z += ez * t + (nx * ey - ny * ex) * u;
    }
    out[i] = x; out[i + 1] = y; out[i + 2] = z;
  }
}

/**
 * Evens out the sheet's normals over their neighbours. A fold stands off the sheet along its normal, so where the
 * sheet is crumpled, raw normals would scatter the garment's points and tear its hem into spikes.
 */
export function calmNormals(edges: ArrayLike<number>, n: Float32Array, spare: Float32Array, rounds = 3) {
  for (let r = 0; r < rounds; r++) {
    spare.set(n);
    for (let e = 0; e < edges.length; e += 2) {
      const a = edges[e] * 3, b = edges[e + 1] * 3;
      n[a] += spare[b]; n[a + 1] += spare[b + 1]; n[a + 2] += spare[b + 2];
      n[b] += spare[a]; n[b + 1] += spare[a + 1]; n[b + 2] += spare[a + 2];
    }
    for (let i = 0; i < n.length; i += 3) {
      const l = 1 / (Math.sqrt(n[i] * n[i] + n[i + 1] * n[i + 1] + n[i + 2] * n[i + 2]) || 1);
      n[i] *= l; n[i + 1] *= l; n[i + 2] *= l;
    }
  }
}

/** Smooth normals per point, so a cut in the picture never shows as a crease in the cloth. */
export function smoothNormals(w: Wear, points: Float32Array, out: Float32Array) {
  const { index, at } = w;
  out.fill(0);
  for (let t = 0; t < index.length; t += 3) {
    const a = at[index[t]] * 3, b = at[index[t + 1]] * 3, c = at[index[t + 2]] * 3;
    const ux = points[b] - points[a], uy = points[b + 1] - points[a + 1], uz = points[b + 2] - points[a + 2];
    const vx = points[c] - points[a], vy = points[c + 1] - points[a + 1], vz = points[c + 2] - points[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    out[a] += nx; out[a + 1] += ny; out[a + 2] += nz;
    out[b] += nx; out[b + 1] += ny; out[b + 2] += nz;
    out[c] += nx; out[c + 1] += ny; out[c + 2] += nz;
  }
  for (let i = 0; i < out.length; i += 3) {
    const l = 1 / (Math.sqrt(out[i] * out[i] + out[i + 1] * out[i + 1] + out[i + 2] * out[i + 2]) || 1);
    out[i] *= l; out[i + 1] *= l; out[i + 2] *= l;
  }
}
