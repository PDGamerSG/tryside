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
  return { edges, slot, verts, into };
}
