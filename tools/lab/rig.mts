// pnpm tsx tools/lab/rig.mts: after a model is rebuilt, copies its skeleton and moves into models/<sex>.rig.glb.
// The movement test needs only these, a tenth of the full model, so it can start long before the person has downloaded.
import { readFileSync, writeFileSync } from "node:fs";

for (const sex of ["f", "m"]) {
  const path = `${process.cwd()}/public/models/${sex}`, glb = readFileSync(`${path}.glb`), jsonLength = glb.readUInt32LE(12);
  const gltf = JSON.parse(glb.toString("utf8", 20, 20 + jsonLength)), bin = 20 + jsonLength + 8;
  const parts: Buffer[] = [], accessors: object[] = [], bufferViews: object[] = [], moved = new Map<number, number>();
  let size = 0;
  const keep = (index: number): number => {
    if (moved.has(index)) return moved.get(index)!;
    const a = gltf.accessors[index], v = gltf.bufferViews[a.bufferView], start = bin + (v.byteOffset ?? 0);
    bufferViews.push({ buffer: 0, byteOffset: size, byteLength: v.byteLength, ...(v.byteStride && { byteStride: v.byteStride }) });
    accessors.push({ ...a, bufferView: bufferViews.length - 1 });
    const padded = Buffer.alloc(Math.ceil(v.byteLength / 4) * 4);
    glb.copy(padded, 0, start, start + v.byteLength);
    parts.push(padded);
    size += padded.length;
    moved.set(index, accessors.length - 1);
    return accessors.length - 1;
  };
  const skin = gltf.skins[0];
  const rig = {
    asset: gltf.asset,
    nodes: gltf.nodes.map(({ name, children, translation, rotation, scale, matrix }: Record<string, unknown>) => ({ name, children, translation, rotation, scale, matrix })),
    skins: [{ joints: skin.joints, inverseBindMatrices: keep(skin.inverseBindMatrices) }],
    animations: gltf.animations.map((m: { name: string; channels: object[]; samplers: { input: number; output: number }[] }) => ({
      name: m.name, channels: m.channels, samplers: m.samplers.map((s) => ({ ...s, input: keep(s.input), output: keep(s.output) })),
    })),
    accessors, bufferViews, buffers: [{ byteLength: size }],
  };
  const text = Buffer.from(JSON.stringify(rig)), json = Buffer.alloc(Math.ceil(text.length / 4) * 4, " ");
  text.copy(json);
  const chunk = (type: number, data: Buffer) => { const head = Buffer.alloc(8); head.writeUInt32LE(data.length, 0); head.writeUInt32LE(type, 4); return [head, data]; };
  const body = Buffer.concat([...chunk(0x4e4f534a, json), ...chunk(0x004e4942, Buffer.concat(parts))]), head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + body.length, 8);
  writeFileSync(`${path}.rig.glb`, Buffer.concat([head, body]));
  console.log(`${sex}: ${glb.length} bytes, rig ${12 + body.length}`);
}
