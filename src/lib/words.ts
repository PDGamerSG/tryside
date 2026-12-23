import type { Move, Verdict, Zone } from "@/contracts";

export const MOVE_LABEL: Record<Move, string> = { walk: "Walk", sit: "Sit", reach: "Reach", bend: "Bend", climb: "Climb" };
export const ZONE_LABEL: Record<Zone, string> = { bust: "chest", waist: "waist", hip: "hip", thigh: "thigh", upperarm: "upper arm", neck: "neck" };
export const VERDICT_WORD: Record<Verdict, string> = { good: "Free", snug: "Snug", tight: "Pulls", fail: "No" };
export const VERDICT_BG: Record<Verdict, string> = { good: "bg-good", snug: "bg-snug", tight: "bg-tight", fail: "bg-fail" };
export const VERDICT_TEXT: Record<Verdict, string> = { good: "text-good", snug: "text-snug", tight: "text-tight", fail: "text-fail" };
