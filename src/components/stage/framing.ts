import type { Move } from "@/contracts";

/** Fingertips in the reach move, as a share of body height. */
export const REACH = 1.21;
/** Share of the frame the figure may fill, so nothing touches the edge. */
const FILL = 0.94;

export const FOV = 26;
/** Where the camera starts, as an angle round the figure from straight ahead, radians. */
export const HOME_ANGLE = Math.atan2(0.4, 0.9);

/** Highest point of the body at nine even steps through each move, as shares of standing height. Read off both bodies, with head and hands added. */
const TOPS: Record<Move, number[]> = {
  walk: [1, 1, 1, 1, 1, 1, 1, 1, 1], climb: [1, 1, 1, 1, 1, 1, 1, 1, 1],
  sit: [1, 0.98, 0.82, 0.76, 0.76, 0.76, 0.82, 0.98, 1], bend: [1, 0.98, 0.78, 0.68, 0.67, 0.68, 0.78, 0.98, 1],
  reach: [1, 1.02, 1.17, 1.21, 1.21, 1.21, 1.17, 1.02, 1],
};
const topAt = (move: Move, at: number) => {
  const k = Math.min(7.999, Math.max(0, at) * 8), i = Math.floor(k);
  return TOPS[move][i] + (TOPS[move][i + 1] - TOPS[move][i]) * (k - i);
};
/** Metres the body spreads to each side and forwards. */
const SPREAD: Record<Move, number> = { walk: 0.42, sit: 0.36, reach: 0.4, bend: 0.62, climb: 0.45 };

export interface CloseUp { aspect: number; move: Move; at: number; tall: number; wide: number; room: { left: number; right: number; top: number; bottom: number } }

/** Where to aim and how far to stand so the body fills the free part of the panel at this moment of the move. */
export function closeUp({ aspect, move, at, tall, wide, room }: CloseUp): { x: number; y: number; distance: number } {
  // Shorter people keep the same camera, so they look shorter. Looking a little ahead keeps a rising head in the picture.
  const top = Math.max(1.65, tall) * Math.max(topAt(move, at), topAt(move, at + 0.07)) + 0.03, low = -0.07;
  const free = { x: 1 - room.left - room.right, y: 1 - room.top - room.bottom }, half = Math.tan((FOV * Math.PI) / 360);
  const high = (top - low) / 2 / (half * free.y * FILL), across = (wide / 2 + SPREAD[move]) / (half * aspect * free.x * FILL);
  return { x: 0, y: (top + low) / 2, distance: Math.max(high, across) + 0.12 };
}
