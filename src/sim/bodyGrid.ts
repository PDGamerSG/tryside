/** Neighbours kept per cloth vertex. Enough to average curvature on a 2-3 cm body mesh. */
export const K = 6;

const CELL = 0.045;

/** Dense uniform grid over the body vertices, rebuilt every frame by counting sort. */
export class BodyGrid {
  private starts = new Int32Array(0);
  private readonly items: Int32Array;
  private readonly cellOf: Int32Array;
  private nx = 0;
  private ny = 0;
  private nz = 0;
  private ox = 0;
  private oy = 0;
  private oz = 0;
  private readonly bestD = new Float64Array(K);
  private pos: Float64Array = new Float64Array(0);
  private nrm: Float64Array = new Float64Array(0);

  /** Which cloth parts each body vertex may touch, as a bit mask. */
  readonly parts: Uint8Array;

  constructor(private readonly count: number) {
    this.parts = new Uint8Array(count).fill(255);
    this.items = new Int32Array(count);
    this.cellOf = new Int32Array(count);
  }

  build(pos: Float64Array, nrm: Float64Array): void {
    this.pos = pos;
    this.nrm = nrm;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity;
    let x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < this.count; i++) {
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (z < z0) z0 = z;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
      if (z > z1) z1 = z;
    }
    this.ox = x0;
    this.oy = y0;
    this.oz = z0;
    this.nx = Math.floor((x1 - x0) / CELL) + 1;
    this.ny = Math.floor((y1 - y0) / CELL) + 1;
    this.nz = Math.floor((z1 - z0) / CELL) + 1;
    const cells = this.nx * this.ny * this.nz;
    if (this.starts.length < cells + 1) this.starts = new Int32Array(cells + 1);
    const { starts, cellOf, items } = this;
    starts.fill(0);
    for (let i = 0; i < this.count; i++) {
      const c =
        (Math.floor((pos[i * 3 + 1] - y0) / CELL) * this.nz +
          Math.floor((pos[i * 3 + 2] - z0) / CELL)) * this.nx +
        Math.floor((pos[i * 3] - x0) / CELL);
      cellOf[i] = c;
      starts[c]++;
    }
    let sum = 0;
    for (let c = 0; c <= cells; c++) {
      const n = starts[c];
      starts[c] = sum;
      sum += n;
    }
    for (let i = 0; i < this.count; i++) items[starts[cellOf[i]]++] = i;
    for (let c = cells; c > 0; c--) starts[c] = starts[c - 1];
    starts[0] = 0;
  }

  /**
   * Writes up to K nearest body vertices, closest first, and returns how many were found.
   * Only vertices facing the same way as `r` count: that is what stops the left trouser leg
   * from colliding with the inside of the right thigh.
   */
  nearest(
    x: number, y: number, z: number,
    rx: number, ry: number, rz: number,
    minDot: number, rings: number, part: number,
    out: Int32Array, offset: number,
  ): number {
    const { starts, items, parts, pos, nrm, bestD, nx, ny, nz } = this;
    const cx = Math.floor((x - this.ox) / CELL);
    const cy = Math.floor((y - this.oy) / CELL);
    const cz = Math.floor((z - this.oz) / CELL);
    const xa = Math.max(0, cx - rings), xb = Math.min(nx - 1, cx + rings);
    const ya = Math.max(0, cy - rings), yb = Math.min(ny - 1, cy + rings);
    const za = Math.max(0, cz - rings), zb = Math.min(nz - 1, cz + rings);
    if (xa > xb) return 0;
    let n = 0;
    for (let iy = ya; iy <= yb; iy++) {
      for (let iz = za; iz <= zb; iz++) {
        const row = (iy * nz + iz) * nx;
        const end = starts[row + xb + 1];
        for (let s = starts[row + xa]; s < end; s++) {
          const i = items[s];
          const i3 = i * 3;
          const dx = x - pos[i3], dy = y - pos[i3 + 1], dz = z - pos[i3 + 2];
          const d = dx * dx + dy * dy + dz * dz;
          if ((parts[i] & part) === 0) continue;
          if (n === K && d >= bestD[K - 1]) continue;
          if (nrm[i3] * rx + nrm[i3 + 1] * ry + nrm[i3 + 2] * rz < minDot) continue;
          let k = n < K ? n++ : K - 1;
          while (k > 0 && bestD[k - 1] > d) {
            bestD[k] = bestD[k - 1];
            out[offset + k] = out[offset + k - 1];
            k--;
          }
          bestD[k] = d;
          out[offset + k] = i;
        }
      }
    }
    return n;
  }
}
