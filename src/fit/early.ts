import type { BodyMeasurements, Fabric, FitReport, Garment } from "../contracts";
import { buildReport, type RunSummary } from "./rate";

/** A run before its cloth has been worked out: how far the hem rises is still unknown. */
export type Pending = Omit<RunSummary, "rideUpCm"> & { rideUpCm?: number };
export type EarlyAnswer = Pick<FitReport, "recommended" | "reasons">;

/** How far a hem might rise, centimetres. The most seen was 7.7, over every garment here on four builds each. */
export const MOST_RIDE = 10;
/** Beyond this many open sizes there are too many cases to try. */
const MOST_OPEN = 8;

/**
 * The advice, as soon as the hems still being worked out can no longer change it.
 *
 * Tightness is known at once, and a rising hem can only lower a size's score. So this tries every
 * size with its open hems at rest and at their worst, and speaks only if all cases agree. One hem
 * rising alone can change which move a sentence names, so those cases count as well.
 */
export function earlyAnswer(garment: Garment, body: BodyMeasurements, fabric: Fabric, runs: Pending[], usual?: string): EarlyAnswer | null {
  const open = garment.sizes.map((s) => s.label).filter((label) => runs.some((r) => r.size === label && r.rideUpCm === undefined));
  if (!runs.length || open.length > MOST_OPEN) return null;
  const cases: ((r: Pending) => boolean)[] = Array.from({ length: 1 << open.length }, (_, mask) => (r) => Boolean(mask & (1 << open.indexOf(r.size))));
  for (const alone of runs) if (alone.rideUpCm === undefined) cases.push((r) => r === alone);
  let answer: EarlyAnswer | null = null;
  for (const rises of cases) {
    const { recommended, reasons } = buildReport(garment, body, fabric, runs.map((r) => ({ ...r, rideUpCm: r.rideUpCm ?? (rises(r) ? MOST_RIDE : 0) })), usual);
    if (answer && answer.recommended !== recommended) return null;
    answer = { recommended, reasons: answer ? answer.reasons.filter((x) => reasons.includes(x)) : reasons };
  }
  if (!answer?.reasons.length) return null;
  // The sentence about the advised size may be the one still open. Never lead with a sentence about another.
  const { recommended, reasons } = answer;
  return recommended && !reasons[0].startsWith(`${recommended} `) ? { recommended, reasons: [`${recommended} is our pick. We are still checking its hem.`, ...reasons] } : answer;
}

/** The size the advice hangs on while it is still open, so its cloth can be worked out first. */
export function decidingSize(garment: Garment, body: BodyMeasurements, fabric: Fabric, runs: Pending[], usual?: string): string | null {
  return buildReport(garment, body, fabric, runs.map((r) => ({ ...r, rideUpCm: r.rideUpCm ?? 0 })), usual).recommended;
}
