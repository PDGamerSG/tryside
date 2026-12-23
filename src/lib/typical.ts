import type { BodySex, GarmentKind, Zone } from "@/contracts";
import { GARMENTS } from "./catalog";

/** Measurements a size chart needs for each kind of garment. */
export const CHART_ZONES: Record<GarmentKind, Zone[]> = {
  tee: ["bust", "waist", "hip"], shirt: ["bust", "waist", "hip"], trousers: ["waist", "hip", "thigh"], dress: ["bust", "waist", "hip"],
};

/** A stand-in chart from our own catalogue, for garments whose chart is not at hand. */
export function typicalChart(kind: GarmentKind, sex: BodySex) {
  const like = GARMENTS.find((g) => g.kind === kind && g.sex === sex) ?? GARMENTS.find((g) => g.kind === kind)!;
  return like.sizes.map((s) => ({ label: s.label, girths: Object.fromEntries(CHART_ZONES[kind].map((z) => [z, s.girths[z]])) }));
}
