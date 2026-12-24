import type { Move, Verdict, Zone } from "@/contracts";

export const MOVE_LABEL: Record<Move, string> = { walk: "Walk", sit: "Sit", reach: "Reach", bend: "Bend", climb: "Climb" };
export const ZONE_LABEL: Record<Zone, string> = { bust: "chest", waist: "waist", hip: "hip", thigh: "thigh", upperarm: "upper arm", neck: "neck" };
export const VERDICT_WORD: Record<Verdict, string> = { good: "Free", snug: "Snug", tight: "Pulls", fail: "Too small" };
