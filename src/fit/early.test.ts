import { describe, expect, it } from "vitest";
import { MOVES, type BodyMeasurements, type Garment } from "../contracts";
import { MOST_RIDE, earlyAnswer, type Pending } from "./early";
import { GARMENTS } from "../lib/catalog";
import { getFabric } from "./fabrics";
import { buildReport } from "./rate";

const denim = getFabric("rigid-denim")!;
const body: BodyMeasurements = { sex: "f", heightCm: 165, girths: { waist: 74, hip: 100, thigh: 57 } };
const jean: Garment = {
  id: "jean", title: "Jean", kind: "trousers", sex: "f", fabricId: "rigid-denim", imageUrl: "", color: "#000",
  sizes: [
    { label: "S", girths: { waist: 72, hip: 98, thigh: 57 } },
    { label: "M", girths: { waist: 76, hip: 103, thigh: 60 } },
    { label: "L", girths: { waist: 80, hip: 108, thigh: 63 } },
  ],
};
const runs = (peaks: Record<string, number>, ride: Record<string, number> = {}): Pending[] =>
  Object.entries(peaks).flatMap(([size, peak]) => MOVES.map((move) => ({ size, move, frames: 60, worstFrame: 30, zones: [{ zone: "hip" as const, peak, frame: 30 }], rideUpCm: ride[size] })));
const early = (r: Pending[]) => earlyAnswer(jean, body, denim, r);

describe("earlyAnswer", () => {
  it("names the size before any cloth is ready when no hem could change it", () => {
    expect(early(runs({ S: 0.2, M: 0.06, L: 0 }))?.recommended).toBe("L");
  });

  it("waits while a rising hem could still move the advice to another size", () => {
    // M and L both move freely. M is the pick unless its hem climbs, which would hand it to L.
    const both = { S: 0.2, M: 0.004, L: 0 };
    expect(early(runs(both))).toBeNull();
    expect(early(runs(both, { M: 0 }))?.recommended).toBe("M");
    expect(early(runs(both, { M: MOST_RIDE }))?.recommended).toBe("L");
  });

  it("never disagrees with the full report, whatever the hems do", () => {
    let spoke = 0;
    for (let i = 0; i < 400; i++) {
      const at = (k: number, top: number) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return (x - Math.floor(x)) * top; };
      const m = at(1, 0.08), peaks = { S: m + at(2, 0.08), M: m, L: Math.max(0, m - at(3, 0.08)) };
      const answer = early(runs(peaks));
      const full = buildReport(jean, body, denim, runs(peaks).map((r, k) => ({ ...r, rideUpCm: at(10 + k, MOST_RIDE) })));
      if (!answer) continue;
      spoke++;
      expect(full.recommended).toBe(answer.recommended);
      for (const reason of answer.reasons) expect(full.reasons).toContain(reason);
    }
    expect(spoke).toBeGreaterThan(100);
  });

  it("says nothing before the first measurement", () => {
    expect(early([])).toBeNull();
  });
});

it("never opens with a sentence about another size", () => {
  for (const g of GARMENTS) {
    const sex = g.sex === "m" ? "m" : "f", fabric = getFabric(g.fabricId)!;
    const runs = g.sizes.flatMap((s, i) => MOVES.map((move) => ({ move, size: s.label, frames: 10, zones: [{ zone: "hip" as const, peak: Math.max(0, 0.2 - i * 0.075), frame: 5 }], worstFrame: 5, positions: new Float32Array(), strain: new Float32Array() })));
    const answer = earlyAnswer(g, { sex, heightCm: 170, girths: { bust: 92, waist: 74, hip: 100 } }, fabric, runs);
    if (answer?.recommended) expect(answer.reasons[0], g.id).toMatch(new RegExp(`^${answer.recommended} `));
  }
});

it("names the closest size at once when nothing fits", () => {
  const answer = early(runs({ S: 0.3, M: 0.2, L: 0.1 }));
  expect(answer?.recommended).toBeNull();
  expect(answer?.reasons[1]).toMatch(/^L comes closest/);
});
