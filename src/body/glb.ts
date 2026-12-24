/**
 * Reads only what the solver needs from a GLB: the skeleton and its animation clips.
 * The rendered model goes through three.js. This path has no DOM, so workers and tests can use it.
 */

interface Accessor { bufferView: number; byteOffset?: number; componentType: number; count: number; type: string }
interface GltfNode { name?: string; children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[]; matrix?: number[] }
interface Gltf {
  accessors: Accessor[];
  bufferViews: { byteOffset?: number; byteStride?: number }[];
  nodes: GltfNode[];
  skins: { joints: number[]; inverseBindMatrices: number }[];
  animations?: {
    name: string;
    channels: { sampler: number; target: { node: number; path: string } }[];
    samplers: { input: number; output: number; interpolation?: string }[];
  }[];
}

export interface Clip {
  name: string;
  fps: number;
  frames: number;
  /** Skinning matrices, frames * bones * 16, column-major. */
  matrices: Float32Array;
  /** Where each joint is, frames * bones * 3, metres on the neutral body. */
  joints: Float32Array;
}

export interface Skeleton {
  bones: string[];
  clips: Record<string, Clip>;
}

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 };

export function multiply(out: Float32Array, o: number, a: ArrayLike<number>, ao: number, b: ArrayLike<number>, bo: number) {
  for (let c = 0; c < 4; c++) {
    const x = b[bo + c * 4], y = b[bo + c * 4 + 1], z = b[bo + c * 4 + 2], w = b[bo + c * 4 + 3];
    for (let r = 0; r < 4; r++) out[o + c * 4 + r] = a[ao + r] * x + a[ao + 4 + r] * y + a[ao + 8 + r] * z + a[ao + 12 + r] * w;
  }
}

function compose(out: Float32Array, o: number, t: ArrayLike<number>, q: ArrayLike<number>, s: ArrayLike<number>) {
  const [x, y, z, w] = [q[0], q[1], q[2], q[3]];
  const r = [
    1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w),
    2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w),
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y),
  ];
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < 3; i++) out[o + c * 4 + i] = r[c * 3 + i] * s[c];
    out[o + c * 4 + 3] = 0;
    out[o + 12 + c] = t[c];
  }
  out[o + 15] = 1;
}

export function readSkeleton(glb: ArrayBuffer): Skeleton {
  const head = new DataView(glb);
  if (head.getUint32(0, true) !== 0x46546c67) throw new Error("Not a GLB file");
  const jsonLength = head.getUint32(12, true);
  const gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, jsonLength))) as Gltf;
  const bin = 20 + jsonLength + 8;

  const read = (index: number): Float32Array => {
    const a = gltf.accessors[index];
    const v = gltf.bufferViews[a.bufferView];
    if (a.componentType !== 5126) throw new Error("Expected float data in the skeleton");
    const n = COMPONENTS[a.type];
    const start = bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const stride = v.byteStride ?? n * 4;
    const out = new Float32Array(a.count * n);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = head.getFloat32(start + i * stride + k * 4, true);
    return out;
  };

  const skin = gltf.skins[0];
  const inverse = read(skin.inverseBindMatrices);
  const parent = new Int32Array(gltf.nodes.length).fill(-1);
  gltf.nodes.forEach((n, i) => n.children?.forEach((c) => (parent[c] = i)));
  const order: number[] = [];
  const visit = (i: number) => { order.push(i); gltf.nodes[i].children?.forEach(visit); };
  parent.forEach((p, i) => { if (p < 0) visit(i); });

  const clips: Record<string, Clip> = {};
  for (const anim of gltf.animations ?? []) {
    const tracks = new Map<number, { rotation?: Float32Array; translation?: Float32Array }>();
    let frames = 0, fps = 30;
    for (const ch of anim.channels) {
      if (anim.samplers[ch.sampler].interpolation === "CUBICSPLINE") throw new Error(`Move ${anim.name} must use linear keys`);
      const times = read(anim.samplers[ch.sampler].input);
      if (times.length > frames) {
        frames = times.length;
        fps = Math.round((frames - 1) / (times[frames - 1] - times[0]));
      }
      if (ch.target.path !== "rotation" && ch.target.path !== "translation") continue;
      const t = tracks.get(ch.target.node) ?? {};
      t[ch.target.path] = read(anim.samplers[ch.sampler].output);
      tracks.set(ch.target.node, t);
    }
    const bones = skin.joints.length;
    const matrices = new Float32Array(frames * bones * 16), joints = new Float32Array(frames * bones * 3);
    const world = new Float32Array(gltf.nodes.length * 16);
    const local = new Float32Array(16);
    for (let f = 0; f < frames; f++) {
      for (const i of order) {
        const n = gltf.nodes[i], t = tracks.get(i);
        if (n.matrix && !t) local.set(n.matrix);
        else {
          // A channel that never changes is exported with fewer keys, so clamp the index.
          const at = (a: Float32Array | undefined, size: number, rest: number[]) =>
            a ? a.subarray(Math.min(f, a.length / size - 1) * size, (Math.min(f, a.length / size - 1) + 1) * size) : rest;
          compose(local, 0, at(t?.translation, 3, n.translation ?? [0, 0, 0]), at(t?.rotation, 4, n.rotation ?? [0, 0, 0, 1]), n.scale ?? [1, 1, 1]);
        }
        if (parent[i] < 0) world.set(local, i * 16);
        else multiply(world, i * 16, world, parent[i] * 16, local, 0);
      }
      skin.joints.forEach((j, b) => {
        multiply(matrices, (f * bones + b) * 16, world, j * 16, inverse, b * 16);
        joints.set(world.subarray(j * 16 + 12, j * 16 + 15), (f * bones + b) * 3);
      });
    }
    clips[anim.name] = { name: anim.name, fps, frames, matrices, joints };
  }
  return { bones: skin.joints.map((j) => gltf.nodes[j].name ?? ""), clips };
}
