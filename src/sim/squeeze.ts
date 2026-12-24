/** The body changes little from one frame to the next, so every sixth is enough. */
const FRAME_STEP = 6;

/**
 * How much the skeleton shortens the cloth at each vertex at the worst moment of the move, as a
 * share of its length in the first frame. High on top of the shoulder when the arms go up.
 */
export function squeezeOf(edges: ArrayLike<number>, targets: Float32Array, frames: number, vertexCount: number): Float64Array {
  const worst = new Float64Array(vertexCount);
  const span = (frame: number, a: number, b: number) => {
    const i = (frame * vertexCount + a) * 3, j = (frame * vertexCount + b) * 3;
    const dx = targets[i] - targets[j], dy = targets[i + 1] - targets[j + 1], dz = targets[i + 2] - targets[j + 2];
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  };
  for (let e = 0; e < edges.length; e += 2) {
    const a = edges[e], b = edges[e + 1];
    const first = Math.max(1e-6, span(0, a, b));
    for (let f = FRAME_STEP; f < frames; f += FRAME_STEP) {
      const shorter = 1 - span(f, a, b) / first;
      if (shorter > worst[a]) worst[a] = shorter;
      if (shorter > worst[b]) worst[b] = shorter;
    }
  }
  return worst;
}
