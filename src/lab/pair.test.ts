import { expect, it } from "vitest";
import { MOVES } from "@/contracts";
import { getFabric } from "@/fit/fabrics";
import { NONE_FIT } from "@/fit/rate";
import { getGarment } from "@/lib/catalog";
import { advisedPair } from "./pair";
import type { Measured } from "./protocol";

const jean = getGarment("rigid-jean-f")!, denim = getFabric(jean.fabricId)!;
const runs = (worst: Record<string, Partial<Record<(typeof MOVES)[number], number>>>) =>
  Object.fromEntries(jean.sizes.flatMap((s) => MOVES.map((m) => [`${s.label}/${m}`, { trace: [0, worst[s.label]?.[m] ?? 0] } as unknown as Measured])));
const says = (recommended: string | null) => ({ recommended, reasons: [recommended ? `${recommended} moves freely.` : NONE_FIT] });

it("puts the advised size beside the next one down", () => {
  expect(advisedPair(jean, says("XL"), runs({ L: { sit: 0.06 } }), denim, "sit", true)).toEqual({ size: "L", against: "XL", move: "sit" });
});
it("puts the smallest size beside the next one up", () => {
  expect(advisedPair(jean, says("XS"), runs({}), denim, "sit", true)).toEqual({ size: "XS", against: "S", move: "sit" });
});
it("changes to the move where the smaller size does worst, unless it already pulls", () => {
  expect(advisedPair(jean, says("L"), runs({ M: { sit: 0.03, climb: 0.06 } }), denim, "sit", true)?.move).toBe("climb");
  expect(advisedPair(jean, says("L"), runs({ M: { sit: 0.05, climb: 0.06 } }), denim, "sit", true)?.move).toBe("sit");
});
it("shows only the advised size where there is no room for two", () => {
  expect(advisedPair(jean, says("L"), runs({}), denim, "sit", false)).toEqual({ size: "L", against: null, move: "sit" });
});
it("shows the largest size when nothing fits, and nothing new when it is not sure", () => {
  expect(advisedPair(jean, says(null), runs({}), denim, "sit", true)).toEqual({ size: "XXL", against: null, move: "sit" });
  expect(advisedPair(jean, { recommended: null, reasons: ["We need your hip."] }, runs({}), denim, "sit", true)).toBeNull();
});
