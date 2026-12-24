import { PerspectiveCamera, Vector3 } from "three";
import type { Move } from "@/contracts";

/** Fingertips in the reach move, as a share of body height, and the space around the feet and elbows in metres. */
export const REACH = 1.21;
const BELOW = 0.06;
/** Front corner of the climbing step, the lowest thing on screen: right of centre and towards the camera. */
const STEP = { x: 0.31, z: 0.46 };
const HALF_WIDTH = 0.5;
/** Share of the frame the figure may fill, so nothing touches the edge. */
const FILL = 0.94;

export const FOV = 26;
/** Where the camera starts, as an angle round the figure from straight ahead, radians. */
export const HOME_ANGLE = Math.atan2(0.4, 0.9);

/** Right edge of the longest garment title laid over the panel, with a gap, pixels. */
const TITLE_EDGE = 285;
/** From the middle of the body to a raised hand, as a share of the panel's height. */
const HAND = 0.19;

/** Moves the figure beside the title so nothing written covers a raised hand. A share of the panel's width. */
export const besideTitle = (width: number, height: number) =>
  Math.min(0.2, Math.max(0.09, (TITLE_EDGE + HAND * height - width / 2) / width));

export interface Framed { position: [number, number, number]; target: [number, number, number] }

/**
 * Where the camera stands so the whole person fits, from the floor to raised fingertips.
 * `shift` moves the figure sideways, as a share of the panel's width.
 */
export function frameFigure(aspect: number, heightCm: number, shift = 0): Framed {
  // Shorter people keep the same camera, so they look shorter.
  const tall = Math.max(165, heightCm) / 100, top = tall * REACH;
  const camera = new PerspectiveCamera(FOV, aspect, 0.1, 30), p = new Vector3();
  const place = (aim: number, d: number) => {
    camera.position.set(d * 0.4, aim + d * 0.055, d * 0.9);
    camera.lookAt(0, aim, 0);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
  };
  const at = (x: number, y: number) => p.set(x * 0.914, y, -x * 0.406).project(camera);
  let aim = top / 2, near = 2, far = 14;
  for (let i = 0; i < 40; i++) {
    const d = (near + far) / 2;
    place(aim, d);
    const up = at(0, top).y, down = -Math.min(at(0, -BELOW).y, p.set(STEP.x, 0, STEP.z).project(camera).y), side = at(HALF_WIDTH, aim).x + Math.abs(shift) * 2;
    if (Math.max((up + down) / 2, side) > FILL) near = d;
    else far = d;
    // Even space above and below.
    aim += ((up - down) / 2) * d * Math.tan((FOV * Math.PI) / 360) * 0.5;
  }
  place(aim, far);
  return { position: camera.position.toArray(), target: [0, aim, 0] };
}

/**
 * Highest and lowest points of the body through each move, as shares of standing height, at 0, 25, 50, 75 and
 * 100% of the move. Read off the skeleton of both bodies, with the hands counted in.
 */
const TOPS: Record<Move, number[]> = { walk: [1, 1, 1, 1, 1], sit: [1, 0.78, 0.76, 0.8, 1], reach: [1, 1.19, 1.2, 1.19, 1], bend: [1, 0.68, 0.62, 0.72, 1], climb: [1, 1.08, 1.12, 1.08, 1] };
/** Metres the body spreads to each side and forwards. */
const SPREAD: Record<Move, number> = { walk: 0.42, sit: 0.36, reach: 0.4, bend: 0.5, climb: 0.45 };

export interface CloseUp { aspect: number; move: Move; at: number; tall: number; wide: number; room: { left: number; right: number; top: number; bottom: number } }

/** Where to aim and how far to stand so the body fills the free part of the panel at this moment of the move. */
export function closeUp({ aspect, move, at, tall, wide, room }: CloseUp): { x: number; y: number; distance: number } {
  const tops = TOPS[move], k = Math.min(3.999, Math.max(0, at) * 4), i = Math.floor(k), t = k - i, ease = t * t * (3 - 2 * t);
  // Shorter people keep the same camera, so they look shorter.
  const top = Math.max(1.65, tall) * (tops[i] + (tops[i + 1] - tops[i]) * ease) + 0.04, low = -0.07;
  const free = { x: 1 - room.left - room.right, y: 1 - room.top - room.bottom }, half = Math.tan((FOV * Math.PI) / 360);
  const high = (top - low) / 2 / (half * free.y * FILL), across = (wide / 2 + SPREAD[move]) / (half * aspect * free.x * FILL);
  return { x: 0, y: (top + low) / 2, distance: Math.max(high, across) + 0.12 };
}
