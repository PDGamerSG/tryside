import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { GarmentTemplate } from "../contracts";

/** Patterns are cut from a body, but loose cloth hangs across the hollow of the seat and does not line it. */
describe.each(["tee-f", "tee-m", "shirt-f", "shirt-m", "dress-f"])("%s", (id) => {
  const { positions } = JSON.parse(readFileSync(`${process.cwd()}/public/garments/${id}.json`, "utf8")) as GarmentTemplate;

  it("spans the seat", () => {
    const back = Array.from({ length: positions.length / 3 }, (_, v) => positions.slice(v * 3, v * 3 + 3)).filter(([x, , z]) => z < 0 && Math.abs(x) < 0.15);
    const hem = Math.min(...back.map(([, y]) => y));
    let seen = 0;
    // Skirt rows are 2 cm apart, so a band of 1.2 cm to each side always holds one.
    for (let y = hem + 0.01; y < hem + 0.2; y += 0.01) {
      const row = back.filter((p) => Math.abs(p[1] - y) < 0.012), middle = row.filter(([x]) => Math.abs(x) < 0.02);
      if (!middle.length) continue;
      seen++;
      const deepest = Math.max(...middle.map(([, , z]) => z)), fullest = Math.min(...row.map(([, , z]) => z));
      expect(deepest - fullest, `${Math.round((y - hem) * 100)} cm above the hem`).toBeLessThan(0.018);
    }
    expect(seen).toBeGreaterThan(8);
  });
});
