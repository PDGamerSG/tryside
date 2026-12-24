import { describe, expect, it } from "vitest";
import { MOVES, type BodyMeasurements, type Garment, type Move, type Zone } from "../contracts";
import { FABRICS, getFabric } from "./fabrics";
import { buildReport, rateSize, type RunSummary } from "./rate";

const denim = getFabric("rigid-denim")!;
const body: BodyMeasurements = { sex: "f", heightCm: 165, girths: { waist: 74, hip: 100, thigh: 57 } };
const jean: Garment = {
  id: "jean", title: "Jean", kind: "trousers", sex: "f", fabricId: "rigid-denim", imageUrl: "", color: "#000",
  sizes: [
    { label: "S", girths: { waist: 72, hip: 98, thigh: 57 } },
    { label: "M", girths: { waist: 76, hip: 103, thigh: 60 } },
    { label: "L", girths: { waist: 80, hip: 108, thigh: 63 } },
    { label: "XL", girths: { waist: 92, hip: 122, thigh: 70 } },
  ],
};

const result = (size: string, move: Move, peak: number, zone: Zone = "hip", rideUpCm = 1): RunSummary => ({
  size, move, frames: 60, rideUpCm, worstFrame: 30, zones: [{ zone: "waist", peak: 0, frame: 0 }, { zone, peak, frame: 30 }],
});
/** Every move gets `rest`, except sitting. */
const runs = (sitting: Record<string, number>, rest = 0.001) =>
  Object.entries(sitting).flatMap(([size, peak]) => MOVES.map((m) => result(size, m, m === "sit" ? peak : Math.min(rest, peak))));

describe("rateSize", () => {
  it("grades strain against what the fabric can take", () => {
    const verdicts = [0, 0.02, 0.035, 0.06, 0.07, 0.3].map((p) => rateSize(jean, jean.sizes[1], body, denim, [result("M", "sit", p)]));
    expect(verdicts.map((v) => v.verdict)).toEqual(["good", "good", "snug", "tight", "fail", "fail"]);
    const scores = verdicts.map((v) => v.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  it("names no zone when nothing is stretched", () => {
    const [move] = rateSize(jean, jean.sizes[1], body, denim, [result("M", "walk", 0)]).moves;
    expect(move).toMatchObject({ verdict: "good", tightestZone: null, score: 100 });
  });

  it("marks down heavy ride-up and flags baggy sizes", () => {
    expect(rateSize(jean, jean.sizes[1], body, denim, [result("M", "reach", 0, "hip", 14)]).verdict).toBe("snug");
    expect(rateSize(jean, jean.sizes[3], body, denim, []).baggy).toBe(true);
    expect(rateSize(jean, jean.sizes[1], body, denim, []).baggy).toBe(false);
  });

  it("treats a broken simulation as a failure, not as a perfect fit", () => {
    expect(rateSize(jean, jean.sizes[1], body, denim, [result("M", "sit", NaN)])).toMatchObject({ verdict: "fail", score: 0 });
  });
});

describe("buildReport", () => {
  it("picks the smaller of two good sizes and says what the next one down does", () => {
    const report = buildReport(jean, body, denim, runs({ S: 0.05, M: 0.01, L: 0, XL: 0 }));
    expect(report).toMatchObject({ recommended: "M", confidence: "high" });
    expect(report.reasons).toContain("S pulls at the hip when you sit.");
  });

  it("says so when two sizes are too close for the ease rule to separate", () => {
    // Rigid denim is comfortable to 2.5%, so about 1.8% while sitting puts a size right beside the limit.
    const beside = (peak: number) => buildReport(jean, body, denim, runs({ S: 0.05, M: peak, L: 0, XL: 0 }, 0));
    for (const peak of [0.016, 0.0185, 0.021]) {
      const report = beside(peak);
      expect(report.sizes[1].score).toBeGreaterThan(86);
      expect(report.sizes[1].score).toBeLessThan(94);
      expect(["M", "L"]).toContain(report.recommended);
      expect(report.confidence).not.toBe("high");
      expect(report.reasons.join(" ")).toContain("It is close between M and L. M sits nearer the body, and L gives more room.");
    }
    const clear = beside(0.004);
    expect(clear).toMatchObject({ recommended: "M", confidence: "high" });
    expect(clear.reasons.join(" ")).not.toContain("It is close");
  });

  it("does not send someone into the smallest size a stretchy cloth can survive", () => {
    const report = buildReport(jean, body, denim, runs({ S: 0.024, M: 0.004, L: 0, XL: 0 }, 0.024));
    expect(report.recommended).toBe("M");
    expect(report.reasons).toContain("S fits closer to the body and still moves with you.");
  });

  it("settles for a snug size with less confidence", () => {
    expect(buildReport(jean, body, denim, runs({ S: 0.09, M: 0.055, L: 0.033 }))).toMatchObject({ recommended: "L", confidence: "medium" });
  });

  it("is not sure without the measurements it needs", () => {
    const report = buildReport(jean, { ...body, girths: { waist: 74 } }, denim, runs({ S: 0, M: 0, L: 0, XL: 0 }));
    expect(report).toMatchObject({ recommended: null, confidence: "low" });
    expect(report.reasons[0]).toContain("your hip measurement");
    const bare = { ...jean, sizes: jean.sizes.map((s) => ({ label: s.label, girths: { waist: s.girths.waist } })) };
    expect(buildReport(bare, body, denim, runs({ M: 0 })).recommended).toBeNull();
  });

  it("is not sure when nothing works", () => {
    const report = buildReport(jean, body, denim, runs({ S: 0.2, M: 0.15, L: 0.12, XL: 0.09 }));
    expect(report).toMatchObject({ recommended: null, confidence: "low" });
    expect(report.reasons.join(" ")).toContain("too small at the hip");
  });

  it("is not sure when two compromises are too close to call", () => {
    const report = buildReport(jean, body, denim, runs({ S: 0.0345, M: 0.034 }));
    expect(report).toMatchObject({ recommended: null, confidence: "low" });
    expect(report.reasons[0]).toContain("too close to call");
  });

  it("does not hide that only a loose size lets the shopper move", () => {
    expect(buildReport(jean, body, denim, runs({ S: 0.2, M: 0.15, L: 0.1, XL: 0 }))).toMatchObject({ recommended: "XL", confidence: "low" });
  });

  it("is not sure when even the smallest size is far too big", () => {
    const small: BodyMeasurements = { ...body, girths: { waist: 58, hip: 80, thigh: 45 } };
    expect(buildReport(jean, small, denim, runs({ S: 0, M: 0, L: 0, XL: 0 })).recommended).toBeNull();
  });

  it("loses confidence over guessed measurements, missing moves and sizes out of order", () => {
    const guessed = buildReport(jean, { ...body, girths: { waist: 74, hip: 100 } }, denim, runs({ S: 0.05, M: 0.01 }));
    expect(guessed.confidence).toBe("medium");
    expect(guessed.reasons.join(" ")).toContain("did not give your thigh");
    expect(buildReport(jean, body, denim, [result("M", "sit", 0.01)]).confidence).toBe("medium");
    expect(buildReport(jean, body, denim, runs({ S: 0.01, M: 0.06, L: 0.01 })).confidence).toBe("low");
  });

  it("has nothing to say before any run is in", () => {
    expect(buildReport(jean, body, denim, []).recommended).toBeNull();
  });
});

describe("fabrics", () => {
  it("have sane, unique entries", () => {
    expect(new Set(FABRICS.map((f) => f.id)).size).toBe(FABRICS.length);
    for (const f of FABRICS) {
      expect(f.comfortStretch).toBeGreaterThan(0);
      expect(f.maxStretch).toBeGreaterThan(f.comfortStretch);
      for (const x of [f.bend, f.friction]) expect(x >= 0 && x <= 1).toBe(true);
    }
  });
});
