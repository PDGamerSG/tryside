import { describe, expect, it } from "vitest";
import { FABRICS, getFabric } from "../fit/fabrics";
import { ZONES } from "../contracts";
import { simulate } from "./solver";
import { bendBelow, cylinderMotion, makeMotion, sizeOf, tubeTemplate } from "./testBodies";

const R = 0.15;
const GIRTH = 2 * Math.PI * R * 100;
const jersey = getFabric("cotton-jersey")!;
const denim = getFabric("rigid-denim")!;
const tube = tubeTemplate({ radius: R + 0.002 });
const vertices = tube.positions.length / 3;
const still = cylinderMotion(tube, 12, () => R);
const run = (scale: number, fabric = jersey, motion = still) =>
  simulate({ template: tube, size: sizeOf(String(scale), GIRTH * scale), fabric, motion });
const strainOf = (r: ReturnType<typeof run>) => r.zones[0].peak;

describe("a tube on a still cylinder", () => {
  it("reports the stretch that geometry demands, for soft and stiff cloth", () => {
    for (const fabric of [jersey, denim]) {
      for (const scale of [0.8, 0.9, 0.95]) {
        const got = strainOf(run(scale, fabric));
        console.log(`${fabric.id} tube at ${scale}: expected ${(1 / scale - 1).toFixed(3)}, got ${got.toFixed(4)}`);
        expect(Math.abs(got - (1 / scale - 1))).toBeLessThan(0.008);
      }
    }
  });

  it("is right on an arm-sized cylinder too", () => {
    const radius = 0.045;
    const sleeve = tubeTemplate({ radius: radius + 0.002, around: 24, rows: 20, height: 0.25, zone: "upperarm" });
    const motion = cylinderMotion(sleeve, 8, () => radius, radius);
    const got = simulate({ template: sleeve, size: sizeOf("S", 2 * Math.PI * radius * 90), fabric: jersey, motion });
    console.log(`arm tube 10% small: ${got.zones[0].peak.toFixed(4)}`);
    expect(got.zones[0].zone).toBe("upperarm");
    expect(Math.abs(got.zones[0].peak - 0.111)).toBeLessThan(0.012);
  });

  it("reports nothing when loose, for every fabric", () => {
    for (const fabric of FABRICS) expect(strainOf(run(1.15, fabric))).toBeLessThan(0.01);
  });

  it("never strains more in a larger size, nor less on a larger body", () => {
    const bySize = [0.85, 0.9, 0.95, 1, 1.05, 1.2].map((s) => strainOf(run(s)));
    const byBody = [0.92, 1, 1.05, 1.1, 1.18].map((s) => strainOf(run(1, jersey, cylinderMotion(tube, 6, () => R * s))));
    console.log("by size", bySize.map((s) => s.toFixed(3)).join(" "), "| by body", byBody.map((s) => s.toFixed(3)).join(" "));
    for (let i = 1; i < bySize.length; i++) expect(bySize[i]).toBeLessThanOrEqual(bySize[i - 1] + 0.003);
    for (let i = 1; i < byBody.length; i++) expect(byBody[i]).toBeGreaterThanOrEqual(byBody[i - 1] - 0.003);
  });

  it("comes to rest and stays there", () => {
    const long = cylinderMotion(tube, 40, () => R);
    for (const scale of [0.95, 1.15]) {
      const r = run(scale, jersey, long);
      const last = (r.frames - 1) * vertices * 3;
      let moved = 0;
      for (let i = 0; i < vertices * 3; i++) moved = Math.max(moved, Math.abs(r.positions[last + i] - r.positions[last - vertices * 3 + i]));
      expect(moved).toBeLessThan(0.002);
      expect(r.rideUpCm).toBeLessThan(0.5);
    }
  });
});

describe("a tube on a moving body", () => {
  const radius = (f: number) => R * (1 + 0.12 * Math.exp(-(((f - 30) / 8) ** 2)));

  it("peaks when the body is widest and never lets the body through", () => {
    const motion = cylinderMotion(tube, 50, radius);
    for (const scale of [0.95, 1, 1.15]) {
      const r = run(scale, jersey, motion);
      const expected = Math.max(0, 1.12 / scale - 1);
      let deepest = 0;
      for (let f = 0; f < r.frames; f++) {
        for (let v = 0; v < vertices; v++) {
          const o = (f * vertices + v) * 3;
          deepest = Math.max(deepest, radius(f) - Math.hypot(r.positions[o], r.positions[o + 2]));
        }
      }
      console.log(`swelling, tube ${scale}: expected ${expected.toFixed(3)}, got ${strainOf(r).toFixed(4)} at frame ${r.worstFrame}, deepest ${(deepest * 1000).toFixed(2)} mm`);
      expect(Math.abs(strainOf(r) - expected)).toBeLessThan(0.012);
      if (expected > 0) expect(Math.abs(r.worstFrame - 30)).toBeLessThanOrEqual(2);
      expect(deepest).toBeLessThan(0.003);
    }
  });

  it("stays finite and in one piece through a sharp bend", () => {
    const angle = (f: number) => 1.4 * Math.min(1, f / 25);
    const motion = makeMotion(
      { radius: R, surface: (a, y, f) => bendBelow([R * Math.sin(a), y, R * Math.cos(a)], 0.9, angle(f), 0.15) },
      tube, 40, (p, f) => bendBelow(p, 0.9, angle(f), 0.15),
    );
    for (const scale of [0.95, 1.15]) {
      const r = run(scale, denim, motion);
      expect(r.positions.every(Number.isFinite)).toBe(true);
      expect(r.strain.every((s) => s >= 0 && s < 1)).toBe(true);
      expect(r.rideUpCm).toBeLessThan(15);
    }
  });
});

describe("size charts with gaps", () => {
  it("borrows a neighbouring zone's scale", () => {
    const r = simulate({ template: tube, size: { label: "S", girths: { waist: GIRTH * 0.9 } }, fabric: jersey, motion: still });
    expect(Math.abs(strainOf(r) - 0.111)).toBeLessThan(0.008);
  });

  it("keeps the template size when the chart is empty", () => {
    expect(strainOf(simulate({ template: tube, size: { label: "?", girths: {} }, fabric: jersey, motion: still }))).toBeLessThan(0.02);
  });

  it("reports zones in the shared order", () => {
    const two = tubeTemplate({ radius: R + 0.002, zoneAt: (h) => (h > 0.5 ? "waist" : "hip") });
    const r = simulate({ template: two, size: { label: "S", girths: { waist: GIRTH * 0.9, hip: GIRTH * 1.1 } }, fabric: jersey, motion: still });
    expect(r.zones.map((z) => z.zone)).toEqual(ZONES.filter((z) => z === "waist" || z === "hip"));
    expect(r.zones[0].peak).toBeGreaterThan(0.09);
    expect(r.zones[1].peak).toBeLessThan(0.05);
  });
});

it("prints how long a run takes", () => {
  const motion = cylinderMotion(tube, 60, radiusAt);
  const start = performance.now();
  run(1, jersey, motion);
  console.log(`${vertices} vertices, 60 frames: ${(performance.now() - start).toFixed(0)} ms`);
  function radiusAt(f: number) { return R * (1 + 0.03 * Math.sin(f / 5)); }
});
