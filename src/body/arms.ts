import type { Clip, Skeleton } from "./glb";
import { normals, skin } from "./motion";
import { armParts, morphed, type BodyShape, type Collider } from "./shape";

/** Space between hand and hip while walking, metres. Room for the cloth of a trouser or a hem. */
const CLEARANCE = 0.012;
/** Arms further out than this no longer look relaxed, radians. */
const MOST = (16 * Math.PI) / 180;
/** Walking frames looked at, as a step. Hands pass the hips slowly enough for this. */
const STRIDE = 4;

const SIDES = [{ name: "Left", out: 1 }, { name: "Right", out: -1 }];

const bone = (skeleton: Skeleton, name: string) => skeleton.bones.findIndex((b) => b.endsWith(name));

/** 1 while an arm hangs, 0 once it points forward or up, where swinging it out would mean something else. */
function hanging(clip: Clip, bones: number, frame: number, shoulder: number, hand: number): number {
  const a = (frame * bones + shoulder) * 3, b = (frame * bones + hand) * 3, j = clip.joints;
  const down = (j[a + 1] - j[b + 1]) / (Math.hypot(j[a] - j[b], j[a + 1] - j[b + 1], j[a + 2] - j[b + 2]) || 1);
  const t = Math.min(1, Math.max(0, (down - 0.2) / 0.6));
  return t * t * (3 - 2 * t);
}

/**
 * How far this body holds its arms out so the hands pass beside the hips and not through them.
 * The moves are the same for everyone, but wider hips need more room.
 */
export function armSwing(collider: Collider, shape: BodyShape, skeleton: Skeleton): number {
  const clip = skeleton.clips.walk, bones = skeleton.bones.length;
  const rest = morphed(collider, shape.morphs), count = rest.length / 3;
  const part = armParts(collider), left = (v: number) => rest[v * 3] > 0;
  const at = new Float32Array(rest.length), facing = new Float32Array(rest.length);
  const looks: { hand: number[][]; hip: number[][]; pivot: ArrayLike<number>; out: number; weight: number }[] = [];
  for (let f = 0; f < clip.frames; f += STRIDE) {
    skin(at, 0, rest, collider.skinIndex, collider.skinWeight, clip.matrices, f * bones * 16, 1);
    facing.fill(0);
    normals(facing, 0, at, collider.triangles, count);
    for (const { name, out } of SIDES) {
      const shoulder = bone(skeleton, `${name}Arm`), hand: number[][] = [], hip: number[][] = [];
      let low = Infinity, high = -Infinity;
      for (let v = 0; v < count; v++) {
        if (part[v] !== 2 || left(v) !== out > 0) continue;
        hand.push([at[v * 3], at[v * 3 + 1], at[v * 3 + 2]]);
        low = Math.min(low, at[v * 3 + 1]);
        high = Math.max(high, at[v * 3 + 1]);
      }
      for (let v = 0; v < count; v++) {
        const y = at[v * 3 + 1];
        if (part[v] || y < low - 0.05 || y > high + 0.05 || at[v * 3] * out < 0.03) continue;
        hip.push([at[v * 3], y, at[v * 3 + 2], facing[v * 3], facing[v * 3 + 1], facing[v * 3 + 2]]);
      }
      const p = (f * bones + shoulder) * 3;
      looks.push({ hand, hip, out, pivot: clip.joints.subarray(p, p + 3), weight: hanging(clip, bones, f, shoulder, bone(skeleton, `${name}Hand`)) });
    }
  }
  const clear = (angle: number) => looks.every(({ hand, hip, pivot, out, weight }) => {
    const s = Math.sin(angle * weight * out), c = Math.cos(angle * weight);
    return hand.every(([hx, hy, z]) => {
      const dx = hx - pivot[0], dy = hy - pivot[1], x = pivot[0] + c * dx - s * dy, y = pivot[1] + s * dx + c * dy;
      let near = Infinity, height = Infinity;
      for (const [bx, by, bz, nx, ny, nz] of hip) {
        const ux = x - bx, uy = y - by, uz = z - bz, d = ux * ux + uy * uy + uz * uz;
        if (d < near) { near = d; height = ux * nx + uy * ny + uz * nz; }
      }
      return height * shape.scale >= CLEARANCE;
    });
  });
  if (clear(0)) return 0;
  let low = 0, high = MOST;
  for (let i = 0; i < 5; i++) {
    const middle = (low + high) / 2;
    if (clear(middle)) high = middle;
    else low = middle;
  }
  return high;
}

/**
 * The same move with hanging arms held out by an angle. `turns` holds the turn of the left and right
 * upper arm about the forward axis in every frame, so the drawn model can do exactly the same.
 */
export function swingArms(skeleton: Skeleton, clip: Clip, angle: number): { clip: Clip; turns: Float32Array } {
  const bones = skeleton.bones.length, turns = new Float32Array(clip.frames * 2);
  if (angle === 0) return { clip, turns };
  const matrices = clip.matrices.slice(), joints = clip.joints.slice();
  SIDES.forEach(({ name, out }, side) => {
    const shoulder = bone(skeleton, `${name}Arm`), hand = bone(skeleton, `${name}Hand`);
    const moved = skeleton.bones.flatMap((b, i) => (new RegExp(`${name}(Arm|ForeArm|Hand)`).test(b) ? [i] : []));
    for (let f = 0; f < clip.frames; f++) {
      const turn = angle * out * hanging(clip, bones, f, shoulder, hand), s = Math.sin(turn), c = Math.cos(turn);
      turns[f * 2 + side] = turn;
      const p = (f * bones + shoulder) * 3, px = clip.joints[p], py = clip.joints[p + 1];
      for (const b of moved) {
        const m = (f * bones + b) * 16, j = (f * bones + b) * 3;
        for (let k = 0; k < 16; k += 4) {
          // Points turn about the shoulder, directions only turn.
          const w = clip.matrices[m + k + 3], x = clip.matrices[m + k] - px * w, y = clip.matrices[m + k + 1] - py * w;
          matrices[m + k] = c * x - s * y + px * w;
          matrices[m + k + 1] = s * x + c * y + py * w;
        }
        const x = clip.joints[j] - px, y = clip.joints[j + 1] - py;
        joints[j] = c * x - s * y + px;
        joints[j + 1] = s * x + c * y + py;
      }
    }
  });
  return { clip: { ...clip, matrices, joints }, turns };
}
