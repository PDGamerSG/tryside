import type { Clip, Skeleton } from "./glb";
import { normals, skin } from "./motion";
import { armParts, morphed, type BodyShape, type Collider } from "./shape";

/** Space between hand and hip while walking, metres. Room for the cloth of a trouser or a hem. */
const CLEARANCE = 0.012;
/** Arms further out than this no longer look relaxed, radians. */
const MOST = (16 * Math.PI) / 180;
/** Walking frames looked at, as a step. Hands pass the hips slowly enough for this. */
const STRIDE = 4;

/** Height of the finger joints over the thigh when a hand rests on it, metres: half a finger, its tip and the cloth. */
const RESTING = 0.045;
/** Furthest a seated hand is lowered or lifted to reach the lap, radians. */
const LIFT = { down: (-12 * Math.PI) / 180, up: (16 * Math.PI) / 180 };

/** What one body's arms add to the shared moves, radians: hanging arms held out, seated hands lifted. */
export interface ArmPose { out: number; lift: number }

const SIDES = [{ name: "Left", out: 1 }, { name: "Right", out: -1 }];

const bone = (skeleton: Skeleton, name: string) => skeleton.bones.findIndex((b) => b.endsWith(name));

/** 1 while an arm hangs, 0 once it points forward or up, where swinging it out would mean something else. */
function hanging(clip: Clip, bones: number, frame: number, shoulder: number, hand: number): number {
  const a = (frame * bones + shoulder) * 3, b = (frame * bones + hand) * 3, j = clip.joints;
  const down = (j[a + 1] - j[b + 1]) / (Math.hypot(j[a] - j[b], j[a + 1] - j[b + 1], j[a + 2] - j[b + 2]) || 1);
  const t = Math.min(1, Math.max(0, (down - 0.2) / 0.6));
  return t * t * (3 - 2 * t);
}

/** 1 while a hand is held out in front, as it is over a lap, and 0 beside the body. */
function forward(clip: Clip, bones: number, frame: number, shoulder: number, hand: number): number {
  const a = (frame * bones + shoulder) * 3, b = (frame * bones + hand) * 3, j = clip.joints;
  const ahead = (j[b + 2] - j[a + 2]) / (Math.hypot(j[a] - j[b], j[a + 1] - j[b + 1], j[a + 2] - j[b + 2]) || 1);
  const t = Math.min(1, Math.max(0, (ahead - 0.1) / 0.4));
  return t * t * (3 - 2 * t);
}

/**
 * How this body carries its arms. The moves are the same for everyone, but wider hips need more
 * room beside them, and a lap is higher on thicker thighs.
 */
export function armPose(collider: Collider, shape: BodyShape, skeleton: Skeleton): ArmPose {
  const out = armSwing(collider, shape, skeleton);
  return { out, lift: lapLift(collider, shape, skeleton, out) };
}

/** Lift that brings the lowest finger to rest on the thigh, whether the shared pose puts it inside or above. */
function lapLift(collider: Collider, shape: BodyShape, skeleton: Skeleton, out: number): number {
  const clip = skeleton.clips.sit, bones = skeleton.bones.length, frame = Math.floor(clip.frames / 2);
  const rest = morphed(collider, shape.morphs), count = rest.length / 3, part = armParts(collider);
  const at = new Float32Array(rest.length), facing = new Float32Array(rest.length);
  skin(at, 0, rest, collider.skinIndex, collider.skinWeight, clip.matrices, frame * bones * 16, 1);
  normals(facing, 0, at, collider.triangles, count);
  const fingers = skeleton.bones.flatMap((b, i) => (/Hand(Index|Middle|Ring|Pinky)\d$/.test(b) ? [i] : []));
  const rests = (lift: number) => {
    const { joints } = carryArms(skeleton, clip, { out, lift }).clip;
    return fingers.every((b) => {
      const j = (frame * bones + b) * 3;
      let near = Infinity, height = Infinity;
      for (let v = 0; v < count; v++) {
        if (part[v]) continue;
        const x = joints[j] - at[v * 3], y = joints[j + 1] - at[v * 3 + 1], z = joints[j + 2] - at[v * 3 + 2], d = x * x + y * y + z * z;
        if (d < near) { near = d; height = x * facing[v * 3] + y * facing[v * 3 + 1] + z * facing[v * 3 + 2]; }
      }
      return height * shape.scale >= RESTING;
    });
  };
  let low = LIFT.down, high = LIFT.up;
  for (let i = 0; i < 7; i++) {
    const middle = (low + high) / 2;
    if (rests(middle)) high = middle;
    else low = middle;
  }
  return high;
}

/** How far this body holds its arms out so the hands pass beside the hips and not through them. */
function armSwing(collider: Collider, shape: BodyShape, skeleton: Skeleton): number {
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
 * The same move with this body's arm pose added. `turns` holds, for every frame, the turn about the
 * forward axis and then about the sideways axis, first for the left upper arm and then for the right,
 * so the drawn model can do exactly the same.
 */
export function carryArms(skeleton: Skeleton, clip: Clip, pose: ArmPose): { clip: Clip; turns: Float32Array } {
  const bones = skeleton.bones.length, turns = new Float32Array(clip.frames * 4);
  const matrices = clip.matrices.slice(), joints = clip.joints.slice();
  SIDES.forEach(({ name, out }, side) => {
    const shoulder = bone(skeleton, `${name}Arm`), hand = bone(skeleton, `${name}Hand`);
    const moved = skeleton.bones.flatMap((b, i) => (new RegExp(`${name}(Arm|ForeArm|Hand)`).test(b) ? [i] : []));
    for (let f = 0; f < clip.frames; f++) {
      const about = pose.out * out * hanging(clip, bones, f, shoulder, hand);
      const over = clip.name === "sit" ? -pose.lift * forward(clip, bones, f, shoulder, hand) : 0;
      turns.set([about, over], f * 4 + side * 2);
      if (!about && !over) continue;
      const s = Math.sin(about), c = Math.cos(about), sx = Math.sin(over), cx = Math.cos(over);
      const p = (f * bones + shoulder) * 3, pivot = clip.joints.subarray(p, p + 3);
      // Points turn about the shoulder, directions only turn.
      const turn = (from: Float32Array, to: Float32Array, i: number, w: number) => {
        const x = from[i] - pivot[0] * w, y = from[i + 1] - pivot[1] * w, z = from[i + 2] - pivot[2] * w;
        const u = s * x + c * y;
        to[i] = c * x - s * y + pivot[0] * w;
        to[i + 1] = cx * u - sx * z + pivot[1] * w;
        to[i + 2] = sx * u + cx * z + pivot[2] * w;
      };
      for (const b of moved) {
        for (let k = 0; k < 16; k += 4) turn(clip.matrices, matrices, (f * bones + b) * 16 + k, k === 12 ? 1 : 0);
        turn(clip.joints, joints, (f * bones + b) * 3, 1);
      }
    }
  });
  return { clip: { ...clip, matrices, joints }, turns };
}
