import { MOVES, type Fabric, type Garment, type Move } from "@/contracts";
import { NONE_FIT, snugLimit } from "@/fit/rate";
import type { EarlyAnswer } from "@/fit/early";
import type { Measured } from "./protocol";

export interface Pair { size: string; against: string | null; move: Move }

/**
 * What the stage should show once the advice is known: the advised size beside the next one down, in the move that
 * tells them apart. The smallest size stands beside the next one up. If nothing fits, the largest stands alone.
 * `wide` is false where there is room for only one dummy. Null means there is no advice to show.
 */
export function advisedPair(garment: Garment, answer: EarlyAnswer, measured: Record<string, Measured>, fabric: Fabric, move: Move, wide: boolean): Pair | null {
  const labels = garment.sizes.map((s) => s.label), best = answer.recommended;
  const most = (label: string, m: Move) => Math.max(0, ...(measured[`${label}/${m}`]?.trace ?? []));
  const hardest = (label: string) => (most(label, move) > snugLimit(fabric) ? move : MOVES.reduce((a, b) => (most(label, b) > most(label, a) + 1e-6 ? b : a), move));
  if (!best) return answer.reasons[0] === NONE_FIT ? { size: labels[labels.length - 1], against: null, move: hardest(labels[labels.length - 1]) } : null;
  const at = labels.indexOf(best);
  if (at < 0) return null;
  const down = labels[at - 1], up = labels[at + 1];
  // A move that already shows the smaller size pulling stays, so the page does not jump for nothing.
  const show = down ? hardest(down) : move;
  if (!wide) return { size: best, against: null, move: show };
  return down ? { size: down, against: best, move: show } : { size: best, against: up ?? null, move: show };
}
