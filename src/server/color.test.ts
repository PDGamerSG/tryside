import { describe, expect, it } from "vitest";
import { type Lab, ciede2000, hexToLab, labToHex, mainColours, rgbToLab } from "./color";

describe("CIEDE2000", () => {
  // Reference pairs from Sharma, Wu and Dalal (2005), table 1.
  it.each<[Lab, Lab, number]>([
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, -1.3802, -84.2814], [50, 0, -82.7485], 1.0],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[50, 2.5, 0], [58, 24, 15], 19.4535],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
    [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
  ])("%j against %j", (a, b, expected) => {
    expect(ciede2000(a, b)).toBeCloseTo(expected, 3);
    expect(ciede2000(b, a)).toBeCloseTo(expected, 3);
  });
});

describe("colours", () => {
  it("converts known sRGB values", () => {
    const red = rgbToLab(255, 0, 0);
    expect(red[0]).toBeCloseTo(53.24, 1);
    expect(red[1]).toBeCloseTo(80.09, 1);
    expect(red[2]).toBeCloseTo(67.2, 1);
    for (const hex of ["#1f3a5f", "#c0392b", "#fdfdfd", "#000000"]) {
      expect(labToHex(hexToLab(hex) as Lab)).toBe(hex);
    }
  });

  it("finds the largest colour and its share", () => {
    const pixels = [...Array(700).fill(rgbToLab(200, 30, 30)), ...Array(300).fill(rgbToLab(20, 40, 160))];
    const [first, second] = mainColours(pixels);
    expect(labToHex(first.lab)).toBe("#c81e1e");
    expect(first.share).toBeCloseTo(0.7, 1);
    expect(second.share).toBeCloseTo(0.3, 1);
  });
});
