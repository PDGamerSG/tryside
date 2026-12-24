import { describe, expect, it } from "vitest";
import { GARMENTS } from "../lib/catalog";
import { wear } from "./testReal";

/**
 * Hands hang beside the hips, right where a hem ends, so every top is checked in every such move.
 * Wide sizes are the hard case: their loose side can swallow an elbow.
 */
describe.each(GARMENTS.filter((g) => g.kind !== "trousers").map((g) => g.id))("%s", (id) => {
  // Seated forearms rest on the lap, where a loose hem lies right beside them and counts as outside.
  it.each([["walk", 0.015], ["sit", 0.03], ["climb", 0.015]] as const)("leaves the forearms free in %s", (move, limit) => {
    for (const look of wear(id, move, ["M", "L", "XL"])) expect(look.trapped).toBeLessThan(limit);
  }, 60_000);
});

/** Raised arms leave the cloth beside the neck about half its room. It must not stand up in a roll. */
describe.each(GARMENTS.filter((g) => g.kind === "tee" || g.kind === "shirt").map((g) => g.id))("%s", (id) => {
  it("lies on raised shoulders without standing up", () => {
    for (const look of wear(id, "reach", ["M", "XL"])) expect(look.shoulderFoldCm).toBeLessThan(70);
  }, 60_000);
});
