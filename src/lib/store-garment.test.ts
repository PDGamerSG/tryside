import { describe, expect, it } from "vitest";
import { readSizes, storeGarment } from "./store-garment";

const jean = { title: "Jean", kind: "trousers", sex: "f", fabric: "rigid-denim", sizes: "S: waist 70, hip 98, thigh 58; M: waist 75, hips 103.5, thigh 61" };

describe("a store's own button", () => {
  it("reads the size chart written on it", () => {
    expect(readSizes("S: chest 98, waist 94,\n  hip 98;\nM: Chest 104, waist 100, hip 104, upper arm 38;")).toEqual([
      { label: "S", girths: { bust: 98, waist: 94, hip: 98 } },
      { label: "M", girths: { bust: 104, waist: 100, hip: 104, upperarm: 38 } },
    ]);
  });

  it("becomes a garment that can be tested", () => {
    expect(storeGarment(jean)).toMatchObject({ title: "Jean", kind: "trousers", sex: "f", fabricId: "rigid-denim", sizes: [{ label: "S" }, { label: "M", girths: { hip: 103.5 } }] });
  });

  it.each([
    [{ kind: "hat" }, "data-kind"], [{ sex: "x" }, "data-sex"], [{ kind: "dress", sex: "m" }, "women's body"], [{ fabric: "steel" }, "data-fabric"],
    [{ sizes: undefined }, "data-sizes"], [{ sizes: "S waist 70" }, "Write each size as"], [{ sizes: "S: waist 70, hip 98" }, "Size S needs thigh"],
    [{ sizes: "S: waist 70, ankle 20" }, "ankle 20"], [{ sizes: "S: waist 7, hip 98, thigh 58" }, "out of range"],
    [{ sizes: `${jean.sizes}; S: waist 70, hip 98, thigh 58` }, "same name"],
  ])("says what to change when it is wrong: %o", (change, words) => {
    expect(() => storeGarment({ ...jean, ...change })).toThrow(words);
  });

  it("ignores a title or colour that is not plain text", () => {
    expect(storeGarment({ ...jean, title: { a: 1 }, color: "url(x)" })).toMatchObject({ title: "This garment", color: "#8a8a86" });
  });
});
