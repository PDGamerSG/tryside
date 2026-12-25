import type { BodyMeasurements, BodySex } from "@/contracts";

export const DEFAULT_BODY: Record<BodySex, BodyMeasurements> = {
  f: { sex: "f", heightCm: 165, girths: { bust: 92, waist: 74, hip: 100 } },
  m: { sex: "m", heightCm: 176, girths: { bust: 100, waist: 86, hip: 100 } },
};

/** Middle of the bust or chest range for each letter code in the European standard EN 13402-3, centimetres. */
const CHEST: Record<BodySex, [string, number][]> = {
  f: [["XS", 78], ["S", 86], ["M", 94], ["L", 102.5], ["XL", 113], ["XXL", 125]],
  m: [["XS", 82], ["S", 90], ["M", 98], ["L", 106], ["XL", 114], ["XXL", 123.5]],
};
/**
 * A body for someone who knows only the letter they usually buy. The standard gives the chest. Waist and hip are
 * our own estimate, spread out from the dummy's proportions, so the page asks for a tape measure to be sure.
 */
export const usualBody = (sex: BodySex, chest: number, heightCm: number): BodyMeasurements => ({
  sex, heightCm,
  girths: sex === "f" ? { bust: Math.round(chest), waist: Math.round(74 + (chest - 92) * 0.9), hip: Math.round(100 + (chest - 92) * 0.9) } : { bust: Math.round(chest), waist: Math.round(chest - 14), hip: Math.round(100 + (chest - 100) * 0.7) },
});
export const USUAL = CHEST;

const LETTERS: Record<string, string> = { xsmall: "XS", extrasmall: "XS", small: "S", medium: "M", large: "L", xlarge: "XL", extralarge: "XL", "2xl": "XXL", xxlarge: "XXL" };
const letterOf = (label: string) => { const plain = label.toLowerCase().replace(/[^a-z0-9]/g, ""); return LETTERS[plain] ?? plain.toUpperCase(); };
/** The garment's own name for a letter: "Medium" for M. Undefined when it is not sold in it. */
export const sizeFor = (sizes: { label: string }[], letter: string) => sizes.find((s) => letterOf(s.label) === letter)?.label;
/** Whether a garment is sold by letter at all, and not by number or in one size. */
export const byLetter = (sizes: { label: string }[]) => sizes.some((s) => ["XS", "S", "M", "L", "XL", "XXL"].includes(letterOf(s.label)));
