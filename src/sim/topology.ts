import type { GarmentTemplate } from "../contracts";
import type { RestShape } from "./rest";

export interface Topology {
  /** Fabric area per vertex, square metres. */
  vertexArea: Float64Array;
  /** Fabric area either side of each edge, square metres. */
  edgeArea: Float64Array;
  /** One for edges on the rim of the cloth, which have a triangle on one side only. */
  rim: Uint8Array;
  /** Rim vertices in order, one list per opening. */
  loops: number[][];
  /** Two triangles that share an edge: the ends of that edge, then the two tips. */
  bendVerts: Int32Array;
  /** Weights for those four vertices. The weighted sum is zero while the two triangles lie flat. */
  bendShare: Float64Array;
  /** Length of that sum when the pair is folded right over, metres. */
  bendSpan: Float64Array;
  /** Distance between the two tips when the pair lies flat, metres. */
  bendRest: Float64Array;
  /** Vertices joined by a straight run of lengthwise edges, with the length of that run. */
  tetherPairs: Int32Array;
  tetherRest: Float64Array;
}

const TETHER_HOPS = [3, 9, 27];

export function buildTopology(template: GarmentTemplate, rest: RestShape): Topology {
  const { edges, triangles, positions } = template;
  const vertexCount = positions.length / 3;
  const edgeCount = edges.length / 2;
  const key = (a: number, b: number) => (a < b ? a * vertexCount + b : b * vertexCount + a);

  const edgeIndex = new Map<number, number>();
  for (let e = 0; e < edgeCount; e++) edgeIndex.set(key(edges[e * 2], edges[e * 2 + 1]), e);

  const lengthOf = (a: number, b: number): number => {
    const e = edgeIndex.get(key(a, b));
    if (e !== undefined) return rest.length[e];
    return Math.hypot(
      positions[a * 3] - positions[b * 3],
      positions[a * 3 + 1] - positions[b * 3 + 1],
      positions[a * 3 + 2] - positions[b * 3 + 2],
    );
  };

  const vertexArea = new Float64Array(vertexCount);
  const edgeArea = new Float64Array(edgeCount);
  const sides = new Uint8Array(edgeCount);
  const wings = new Map<number, number>();
  const bendVerts: number[] = [];
  const bendShare: number[] = [];
  const bendSpan: number[] = [];
  const bendRest: number[] = [];

  for (let t = 0; t < triangles.length; t += 3) {
    const tri = [triangles[t], triangles[t + 1], triangles[t + 2]];
    const la = lengthOf(tri[1], tri[2]);
    const lb = lengthOf(tri[2], tri[0]);
    const lc = lengthOf(tri[0], tri[1]);
    const s = (la + lb + lc) / 2;
    const area = Math.sqrt(Math.max(0, s * (s - la) * (s - lb) * (s - lc)));
    for (let c = 0; c < 3; c++) {
      vertexArea[tri[c]] += area / 3;
      const a = tri[(c + 1) % 3], b = tri[(c + 2) % 3], tip = tri[c];
      const k = key(a, b);
      const e = edgeIndex.get(k);
      if (e !== undefined) {
        edgeArea[e] += area;
        sides[e]++;
      }
      const other = wings.get(k);
      if (other === undefined) {
        wings.set(k, tip);
      } else if (other !== tip) {
        const base = lengthOf(a, b);
        const one = apex(base, lengthOf(a, other), lengthOf(b, other));
        const two = apex(base, lengthOf(a, tip), lengthOf(b, tip));
        const height = Math.max(1e-6, one.height + two.height);
        // Laid flat, the line between the tips crosses the shared edge's line at one point. Written
        // once from the edge and once from the tips, its two places part only when the pair folds.
        const s = two.height / height;
        const at = (one.along * s + two.along * (1 - s)) / base;
        bendVerts.push(a, b, other, tip);
        bendShare.push(1 - at, at, -s, s - 1);
        bendSpan.push((2 * one.height * two.height) / height);
        bendRest.push(Math.hypot(one.along - two.along, height));
      }
    }
  }

  const rim = sides.map((count) => (count === 1 ? 1 : 0));
  const tethers = buildTethers(template, rest, vertexCount);
  return {
    vertexArea,
    edgeArea,
    rim,
    loops: rimLoops(edges, rim),
    bendVerts: Int32Array.from(bendVerts),
    bendShare: Float64Array.from(bendShare),
    bendSpan: Float64Array.from(bendSpan),
    bendRest: Float64Array.from(bendRest),
    ...tethers,
  };
}

function rimLoops(edges: ArrayLike<number>, rim: Uint8Array): number[][] {
  const next = new Map<number, number[]>();
  for (let e = 0; e < rim.length; e++) {
    if (!rim[e]) continue;
    const a = edges[e * 2], b = edges[e * 2 + 1];
    next.set(a, [...(next.get(a) ?? []), b]);
    next.set(b, [...(next.get(b) ?? []), a]);
  }
  const seen = new Set<number>();
  const loops: number[][] = [];
  for (const start of next.keys()) {
    const loop: number[] = [];
    let v: number | undefined = start;
    while (v !== undefined && !seen.has(v)) {
      seen.add(v);
      loop.push(v);
      v = next.get(v)!.find((w) => !seen.has(w));
    }
    if (loop.length > 2) loops.push(loop);
  }
  return loops;
}

/** Where the tip of a triangle sits: how far along its base, and how high above it. */
function apex(base: number, a: number, b: number): { along: number; height: number } {
  const along = (base * base + a * a - b * b) / (2 * base);
  return { along, height: Math.sqrt(Math.max(0, a * a - along * along)) };
}

/**
 * One pass over single edges carries weight only a few rows per step, so hanging cloth would
 * sag like rubber. These longer links carry it straight up to whatever is holding the garment.
 */
function buildTethers(template: GarmentTemplate, rest: RestShape, vertexCount: number) {
  const { edges, positions } = template;
  const degree = new Int32Array(vertexCount + 1);
  const lengthwise = (e: number) => rest.girthShare[e] < 0.15;
  const edgeCount = edges.length / 2;
  for (let e = 0; e < edgeCount; e++) {
    if (!lengthwise(e)) continue;
    degree[edges[e * 2] + 1]++;
    degree[edges[e * 2 + 1] + 1]++;
  }
  for (let v = 0; v < vertexCount; v++) degree[v + 1] += degree[v];
  const fill = degree.slice();
  const nextVertex = new Int32Array(degree[vertexCount]);
  const nextEdge = new Int32Array(degree[vertexCount]);
  for (let e = 0; e < edgeCount; e++) {
    if (!lengthwise(e)) continue;
    const a = edges[e * 2], b = edges[e * 2 + 1];
    nextVertex[fill[a]] = b;
    nextEdge[fill[a]++] = e;
    nextVertex[fill[b]] = a;
    nextEdge[fill[b]++] = e;
  }

  const pairs: number[] = [];
  const lengths: number[] = [];
  const longest = TETHER_HOPS[TETHER_HOPS.length - 1];
  for (let start = 0; start < vertexCount; start++) {
    for (let s = degree[start]; s < degree[start + 1]; s++) {
      let previous = start;
      let current = nextVertex[s];
      let total = rest.length[nextEdge[s]];
      for (let hop = 2; hop <= longest; hop++) {
        const px = positions[current * 3] - positions[previous * 3];
        const py = positions[current * 3 + 1] - positions[previous * 3 + 1];
        const pz = positions[current * 3 + 2] - positions[previous * 3 + 2];
        const pl = Math.hypot(px, py, pz) || 1;
        let best = -1;
        let bestCos = 0.8;
        for (let q = degree[current]; q < degree[current + 1]; q++) {
          const c = nextVertex[q];
          const dx = positions[c * 3] - positions[current * 3];
          const dy = positions[c * 3 + 1] - positions[current * 3 + 1];
          const dz = positions[c * 3 + 2] - positions[current * 3 + 2];
          const cos = (dx * px + dy * py + dz * pz) / (pl * (Math.hypot(dx, dy, dz) || 1));
          if (cos > bestCos) {
            bestCos = cos;
            best = q;
          }
        }
        if (best < 0) break;
        previous = current;
        current = nextVertex[best];
        total += rest.length[nextEdge[best]];
        if (start < current && TETHER_HOPS.includes(hop)) {
          pairs.push(start, current);
          lengths.push(total);
        }
      }
    }
  }
  return { tetherPairs: Int32Array.from(pairs), tetherRest: Float64Array.from(lengths) };
}

/**
 * Solve order in which edges of one colour share no vertex, girth edges first. Solved in mesh
 * order, a tight ring ends up slack where the pass begins and overstretched where it ends;
 * alternating colours leave neighbours off by equal and opposite amounts instead.
 */
export function colourOrder(edges: ArrayLike<number>, girthShare: Float64Array, vertexCount: number): Int32Array {
  const edgeCount = girthShare.length;
  const used = new Int32Array(vertexCount);
  const colour = new Int32Array(edgeCount);
  let colours = 0;
  const assign = (wanted: (share: number) => boolean) => {
    const first = colours;
    used.fill(0);
    for (let e = 0; e < edgeCount; e++) {
      if (!wanted(girthShare[e])) continue;
      const a = edges[e * 2], b = edges[e * 2 + 1];
      const taken = used[a] | used[b];
      let c = 0;
      while (c < 30 && taken & (1 << c)) c++;
      used[a] |= 1 << c;
      used[b] |= 1 << c;
      colour[e] = first + c;
      colours = Math.max(colours, first + c + 1);
    }
  };
  assign((s) => s > 0.85);
  assign((s) => s < 0.15);
  assign((s) => s >= 0.15 && s <= 0.85);
  const start = new Int32Array(colours + 1);
  for (let e = 0; e < edgeCount; e++) start[colour[e] + 1]++;
  for (let c = 0; c < colours; c++) start[c + 1] += start[c];
  const order = new Int32Array(edgeCount);
  for (let e = 0; e < edgeCount; e++) order[start[colour[e]]++] = e;
  return order;
}
