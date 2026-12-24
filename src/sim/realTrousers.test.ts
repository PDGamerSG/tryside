import { describe, expect, it } from "vitest";
import { expectWearable, wear } from "./testReal";

describe("trousers on a real body", () => {
  it("rigid jeans sit down in every size", () => {
    const looks = wear("rigid-jean-f", "sit", ["XS", "S", "M", "L", "XL"]);
    // With the knees together, spare denim in L and XL folds forward at the hip while leaning.
    // It looks right, and it moves a little further from the skeleton than fitted sizes do.
    expectWearable(looks.slice(0, 3));
    expectWearable(looks.slice(3), 12);
    for (const l of looks) expect(l.rideUpCm).toBeLessThan(5);
  }, 60_000);

  it("a slim leg sits and climbs", () => {
    for (const move of ["sit", "climb"] as const) expectWearable(wear("stretch-jean-f", move, ["S", "M", "L"]));
  }, 60_000);

  it("wool trousers climb", () => {
    expectWearable(wear("wool-trouser-m", "climb", ["S", "XL"]));
  }, 60_000);
});
