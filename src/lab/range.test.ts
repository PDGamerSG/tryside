import { expect, it } from "vitest";
import shown from "@/data/jean-range.json";
import { hipRange } from "./range";

it("shows stores the same hips as the engine works out", () => {
  expect(shown).toEqual(hipRange((path) => `public${path.split("?")[0]}`));
}, 60_000);
