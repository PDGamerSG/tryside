import { type FitReport, MOVES, type Move, type Verdict, type Zone } from "../../contracts";

/** M is recommended. The listed moves are tight at the given zone in M; S is worse everywhere. */
export function fitReport(garmentId: string, tight: Partial<Record<Move, Zone>> = {}, score = 80): FitReport {
  const size = (label: string, bad: (m: Move) => Zone | null, verdict: Verdict, total: number) => ({
    size: label,
    score: total,
    verdict,
    baggy: false,
    moves: MOVES.map((move) => {
      const zone = bad(move);
      return {
        move,
        verdict: (zone ? "tight" : "good") as Verdict,
        score: zone ? 40 : 90,
        tightestZone: zone,
        peakStrain: zone ? 0.09 : 0.01,
        rideUpCm: move === "reach" ? 4.2 : 0,
        worstFrame: 10,
      };
    }),
  });
  return {
    garmentId,
    sizes: [size("S", () => "hip", "fail", 30), size("M", (m) => tight[m] ?? null, "snug", score)],
    recommended: "M",
    confidence: "medium",
    reasons: ["M gives more room at the hips."],
  };
}
