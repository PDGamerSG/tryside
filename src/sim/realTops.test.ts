import { describe, expect, it } from "vitest";
import { expectWearable, wear } from "./testReal";

describe("tops and dresses on a real body", () => {
  it("shirts and tees ride up a little when reaching", () => {
    for (const id of ["jersey-tee-f", "linen-shirt-m"]) {
      const looks = wear(id, "reach", ["S", "XL"]);
      expectWearable(looks);
      for (const l of looks) expect(l.rideUpCm).toBeLessThan(8);
    }
  }, 60_000);

  it("a satin dress is not dragged up by raised arms", () => {
    const looks = wear("satin-dress-f", "reach", ["M", "L", "XL"]);
    expectWearable(looks);
    for (const l of looks) expect(l.rideUpCm).toBeLessThan(8);
  }, 60_000);

  // A seated skirt hangs off the thigh instead of following it, so it strays further.
  it("a satin dress sits down and bends", () => {
    expectWearable(wear("satin-dress-f", "sit", ["S", "XL"]), 22);
    expectWearable(wear("satin-dress-f", "bend", ["M"]), 22);
  }, 60_000);
});
