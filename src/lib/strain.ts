import type { Verdict } from "@/contracts";

const EASY = [1, 0.78, 0.1], TIGHT = [1, 0.42, 0], LIMIT = [0.82, 0, 0.1];

const mix = (a: number[], b: number[], t: number) => a.map((x, i) => x + (b[i] - x) * t);

/**
 * Colour and cover for a strain level, where 1 is the comfort limit and 2 the cloth's own limit.
 * Easy cloth keeps its real colour, so only trouble is painted.
 */
export function strainColor(level: number): [number, number, number, number] {
  const c = level < 1 ? mix(EASY, TIGHT, level) : mix(TIGHT, LIMIT, Math.min(1, level - 1));
  const t = Math.min(1, Math.max(0, (level - 0.35) / 0.65));
  return [c[0], c[1], c[2], t * t * (3 - 2 * t)];
}

export function strainLevel(strain: number, comfort: number, max: number) {
  return strain <= comfort ? strain / comfort : 1 + Math.min(1, (strain - comfort) / (max - comfort));
}

export const VERDICT_LABEL: Record<Verdict, string> = { good: "Moves freely", snug: "Snug", tight: "Pulls", fail: "Won't work" };
