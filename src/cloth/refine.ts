/** One round of Loop subdivision, kept as weights so that it can be replayed on every frame. */
export interface Refined {
  /** Vertices before and after. The first `coarse` fine vertices are the old ones. */
  coarse: number;
  count: number;
  triangles: Uint32Array;
  edges: Uint32Array;
  /** Coarse edge that each fine edge is cut from or runs alongside. */
  along: Uint32Array;
  /** Sparse weights: fine vertex v is the sum of coarse[from[k]] * share[k] for k in start[v]..start[v + 1]. */
  start: Uint32Array;
  from: Uint32Array;
  share: Float32Array;
  /** The two coarse vertices each new vertex lies between. */
  between: Uint32Array;
  /** Fine vertices on an open edge. */
  rim: Uint8Array;
}

export function refine(count: number, triangles: ArrayLike<number>): Refined {
  const key = (a: number, b: number) => (a < b ? a * count + b : b * count + a);
  const index = new Map<number, number>(), ends: number[] = [], tips: number[][] = [];
  const edgeOf = (a: number, b: number, tip: number) => {
    const k = key(a, b);
    let e = index.get(k);
    if (e === undefined) { e = tips.length; index.set(k, e); ends.push(Math.min(a, b), Math.max(a, b)); tips.push([]); }
    tips[e].push(tip);
    return e;
  };
  const triCount = triangles.length / 3, fine: number[] = [], edges: number[] = [], along: number[] = [];
  for (let t = 0; t < triCount; t++) {
    const a = triangles[t * 3], b = triangles[t * 3 + 1], c = triangles[t * 3 + 2];
    const ab = edgeOf(a, b, c), bc = edgeOf(b, c, a), ca = edgeOf(c, a, b);
    const x = count + ab, y = count + bc, z = count + ca;
    fine.push(a, x, z, x, b, y, z, y, c, x, y, z);
    // The inner triangle's sides run alongside the opposite sides of the old one, at half their length.
    edges.push(z, x, x, y, y, z);
    along.push(bc, ca, ab);
  }
  const edgeCount = tips.length;
  for (let e = 0; e < edgeCount; e++) {
    edges.push(ends[e * 2], count + e, count + e, ends[e * 2 + 1]);
    along.push(e, e);
  }
  const around: number[][] = Array.from({ length: count }, () => []), rimAround: number[][] = Array.from({ length: count }, () => []);
  for (let e = 0; e < edgeCount; e++) {
    const a = ends[e * 2], b = ends[e * 2 + 1];
    around[a].push(b); around[b].push(a);
    if (tips[e].length === 1) { rimAround[a].push(b); rimAround[b].push(a); }
  }
  const total = count + edgeCount, start = new Uint32Array(total + 1), from: number[] = [], share: number[] = [], rim = new Uint8Array(total);
  for (let v = 0; v < count; v++) {
    start[v] = from.length;
    if (rimAround[v].length) {
      rim[v] = 1;
      from.push(v); share.push(0.75);
      for (const w of rimAround[v]) { from.push(w); share.push(0.25 / rimAround[v].length); }
    } else {
      const n = around[v].length, beta = n === 3 ? 3 / 16 : 3 / (8 * n);
      from.push(v); share.push(1 - n * beta);
      for (const w of around[v]) { from.push(w); share.push(beta); }
    }
  }
  for (let e = 0; e < edgeCount; e++) {
    start[count + e] = from.length;
    if (tips[e].length === 1) { rim[count + e] = 1; from.push(ends[e * 2], ends[e * 2 + 1]); share.push(0.5, 0.5); }
    else { from.push(ends[e * 2], ends[e * 2 + 1], tips[e][0], tips[e][1]); share.push(0.375, 0.375, 0.125, 0.125); }
  }
  start[total] = from.length;
  return {
    coarse: count, count: total, triangles: Uint32Array.from(fine), edges: Uint32Array.from(edges), along: Uint32Array.from(along),
    start, from: Uint32Array.from(from), share: Float32Array.from(share), between: Uint32Array.from(ends), rim,
  };
}

/** Replays the subdivision on any per-vertex numbers, `size` of them for each vertex. */
export function spread(r: Refined, values: ArrayLike<number>, size: number, out: Float32Array, at = 0): Float32Array {
  for (let v = 0; v < r.count; v++)
    for (let c = 0; c < size; c++) {
      let s = 0;
      for (let k = r.start[v]; k < r.start[v + 1]; k++) s += values[at + r.from[k] * size + c] * r.share[k];
      out[v * size + c] = s;
    }
  return out;
}
