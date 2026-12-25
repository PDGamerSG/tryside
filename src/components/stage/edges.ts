/** Finds open edges and, for each vertex on one, the neighbour that points into the cloth. */
export function openEdges(triangles: number[]) {
  const seen = new Map<string, [number, number, number]>();
  for (let i = 0; i < triangles.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = triangles[i + k], b = triangles[i + ((k + 1) % 3)], c = triangles[i + ((k + 2) % 3)];
      const id = a < b ? `${a},${b}` : `${b},${a}`;
      if (seen.has(id)) seen.delete(id);
      else seen.set(id, [a, b, c]);
    }
  const edges = [...seen.values()], slot = new Map<number, number>(), verts: number[] = [], into: number[][] = [];
  for (const [a, b, c] of edges)
    for (const v of [a, b]) {
      if (!slot.has(v)) { slot.set(v, verts.length); verts.push(v); into.push([]); }
      into[slot.get(v)!].push(c);
    }
  // Walks each opening round, so that lines can be sewn along it.
  const next = new Map(edges.map(([a, b]) => [a, b])), loops: number[][] = [], done = new Set<number>();
  for (const [from] of edges) {
    if (done.has(from)) continue;
    const loop: number[] = [];
    for (let v: number | undefined = from; v !== undefined && !done.has(v); v = next.get(v)) { done.add(v); loop.push(v); }
    if (loop.length > 5) loops.push(loop);
  }
  return { edges, slot, verts, into, loops };
}
