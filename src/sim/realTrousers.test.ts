import { describe, expect, it } from "vitest";
import { expectWearable, wear } from "./testReal";

describe("trousers on a real body", () => {
  it("rigid jeans sit down in every size", () => {
    const looks = wear("rigid-jean-f", "sit", ["XS", "S", "M", "L", "XL"]);
    expectWearable(looks);
    for (const l of looks) expect(l.rideUpCm).toBeLessThan(5);
  }, 60_000);

  it("wool trousers climb", () => {
    expectWearable(wear("wool-trouser-m", "climb", ["S", "XL"]));
  }, 60_000);
});
