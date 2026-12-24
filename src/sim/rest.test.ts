import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { GarmentTemplate } from "../contracts";
import { GARMENTS } from "../lib/catalog";
import { restShape } from "./rest";

/** A step in girth where two zones meet makes a thick roll of cloth around the waist. */
it.each(GARMENTS.filter((g) => g.kind !== "trousers"))("$id is cut without a step between zones", (g) => {
  const t = JSON.parse(readFileSync(`${process.cwd()}/public/garments/${g.kind}-${g.sex}.json`, "utf8")) as GarmentTemplate;
  const { tapes, y, cm } = t.seam!;
  for (const size of g.sizes) {
    const { length, girthShare } = restShape(t, size);
    // Mean girth per 2 cm of height, from how much the edges that run around the body were scaled.
    const rows = new Map<number, number[]>();
    t.edgeDu.forEach((du, e) => {
      const h = (t.positions[t.edges[e * 2] * 3 + 1] + t.positions[t.edges[e * 2 + 1] * 3 + 1]) / 2;
      if (t.edgeZone[e] > 2 || girthShare[e] < 0.98 || h < tapes.hip || h > tapes.waist) return;
      const k = Math.max(0, y.findIndex((v) => v > h) - 1);
      const own = cm[k] + ((cm[k + 1] - cm[k]) * (h - y[k])) / (y[k + 1] - y[k]);
      rows.set(k, [...(rows.get(k) ?? []), (length[e] / du) * own]);
    });
    const girths = [...rows].sort((a, b) => a[0] - b[0]).map(([, v]) => v.reduce((a, b) => a + b) / v.length);
    expect(girths.length).toBeGreaterThan(6);
    for (let i = 1; i < girths.length; i++) expect(Math.abs(girths[i] - girths[i - 1])).toBeLessThan(3.5);
  }
});
