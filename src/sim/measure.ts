import type { GarmentTemplate } from "../contracts";
import type { RestShape } from "./rest";

const SMOOTHING = 2;

/** Reads girth strain per vertex, for colouring the garment. Ratings use rings instead. */
export class StrainMeter {
  private readonly weight: Float64Array;
  private readonly total: Float64Array;
  private readonly sum: Float64Array;
  private readonly value: Float64Array;
  private readonly next: Float64Array;
  private readonly degree: Float64Array;

  constructor(private readonly template: GarmentTemplate, private readonly rest: RestShape) {
    const vertexCount = template.positions.length / 3;
    const edgeCount = template.edges.length / 2;
    this.weight = new Float64Array(edgeCount);
    this.total = new Float64Array(vertexCount);
    this.sum = new Float64Array(vertexCount);
    this.value = new Float64Array(vertexCount);
    this.next = new Float64Array(vertexCount);
    this.degree = new Float64Array(vertexCount);
    for (const v of template.edges) this.degree[v]++;
    for (let e = 0; e < edgeCount; e++) {
      // A diagonal mixes girth stretch with lengthwise stretch and shear, so it barely counts.
      // Longer edges also say more than slivers do.
      const w = rest.girthShare[e] ** 4 * rest.length[e] * 100;
      this.weight[e] = w;
      for (let side = 0; side < 2; side++) {
        const v = template.edges[e * 2 + side];
        this.total[v] += w;
      }
    }
  }

  measure(x: Float64Array, out: Float32Array, offset: number): void {
    const { weight, sum, total, rest } = this;
    const { edges } = this.template;
    sum.fill(0);
    for (let e = 0; e < weight.length; e++) {
      const w = weight[e];
      if (w < 1e-4) continue;
      const a = edges[e * 2], b = edges[e * 2 + 1];
      const dx = x[a * 3] - x[b * 3];
      const dy = x[a * 3 + 1] - x[b * 3 + 1];
      const dz = x[a * 3 + 2] - x[b * 3 + 2];
      const s = w * (Math.sqrt(dx * dx + dy * dy + dz * dz) / rest.length[e] - 1);
      sum[a] += s;
      sum[b] += s;
    }
    // Smoothing before clamping lets the sideways jitter of neighbouring edges cancel out.
    const { value, next, degree } = this;
    for (let v = 0; v < total.length; v++) value[v] = total[v] > 1e-3 ? sum[v] / total[v] : 0;
    for (let pass = 0; pass < SMOOTHING; pass++) {
      next.fill(0);
      for (let e = 0; e < weight.length; e++) {
        const a = edges[e * 2], b = edges[e * 2 + 1];
        next[a] += value[b];
        next[b] += value[a];
      }
      for (let v = 0; v < total.length; v++) value[v] = degree[v] > 0 ? (value[v] + next[v] / degree[v]) / 2 : value[v];
    }
    for (let v = 0; v < total.length; v++) out[offset + v] = Math.max(0, value[v]);
  }
}

/**
 * Hem travel along the garment's own lengthwise direction, compared with where the skeleton
 * alone would put it, and counted from the settled first frame. Each separate hem loop is
 * averaged on its own so that one lifted trouser leg is not hidden by the other.
 */
export function measureRideUp(
  template: GarmentTemplate, rest: RestShape,
  positions: Float32Array, targets: Float32Array, frames: number,
): number {
  const { hem, edges } = template;
  if (hem.length === 0) return 0;
  const vertexCount = template.positions.length / 3;
  const slot = new Int32Array(vertexCount).fill(-1);
  hem.forEach((v, i) => (slot[v] = i));
  const inward: number[][] = hem.map(() => []);
  const loop = hem.map((_, i) => i);
  const root = (i: number): number => (loop[i] === i ? i : (loop[i] = root(loop[i])));
  for (let e = 0; e < edges.length / 2; e++) {
    const a = edges[e * 2], b = edges[e * 2 + 1];
    const sa = slot[a], sb = slot[b];
    if (sa >= 0 && sb >= 0) loop[root(sa)] = root(sb);
    else if (rest.girthShare[e] < 0.5 && sa >= 0) inward[sa].push(b);
    else if (rest.girthShare[e] < 0.5 && sb >= 0) inward[sb].push(a);
  }

  const sums = new Float64Array(hem.length);
  const counts = new Float64Array(hem.length);
  const start = new Float64Array(hem.length);
  let highest = 0;
  for (let f = 0; f < frames; f++) {
    const base = f * vertexCount * 3;
    sums.fill(0);
    counts.fill(0);
    for (let i = 0; i < hem.length; i++) {
      const v = base + hem[i] * 3;
      let ux = 0, uy = 0, uz = 0;
      for (const n of inward[i]) {
        ux += targets[base + n * 3] - targets[v];
        uy += targets[base + n * 3 + 1] - targets[v + 1];
        uz += targets[base + n * 3 + 2] - targets[v + 2];
      }
      let l = Math.hypot(ux, uy, uz);
      if (l < 1e-6) {
        ux = 0;
        uy = 1;
        uz = 0;
        l = 1;
      }
      const r = root(i);
      counts[r]++;
      sums[r] +=
        ((positions[v] - targets[v]) * ux +
          (positions[v + 1] - targets[v + 1]) * uy +
          (positions[v + 2] - targets[v + 2]) * uz) / l;
    }
    for (let i = 0; i < hem.length; i++) {
      if (counts[i] === 0) continue;
      const mean = sums[i] / counts[i];
      if (f === 0) start[i] = mean;
      else highest = Math.max(highest, mean - start[i]);
    }
  }
  return highest * 100;
}
