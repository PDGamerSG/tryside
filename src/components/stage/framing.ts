import { PerspectiveCamera, Vector3 } from "three";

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
