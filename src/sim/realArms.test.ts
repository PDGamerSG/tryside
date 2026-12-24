import { describe, expect, it } from "vitest";
import { GARMENTS } from "../lib/catalog";
import { wear } from "./testReal";

/** Hands hang beside the hips, right where a hem ends, so every top is checked in every such move. */
describe.each(GARMENTS.filter((g) => g.kind !== "trousers").map((g) => g.id))("%s", (id) => {
  it.each(["walk", "sit", "climb"] as const)("leaves the forearms free in %s", (move) => {
    for (const look of wear(id, move, ["M"])) expect(look.trapped).toBeLessThan(0.03);
  }, 60_000);
});
