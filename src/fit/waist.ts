import type { BodyMeasurements, Garment } from "@/contracts";
import { getFabric } from "./fabrics";

/** Whether a waistband would have to stretch past comfort if this waist grew as much as the widest study found. Our own dummy's waist stays still. */
export function snugWaist(garment: Pick<Garment, "kind" | "fabricId" | "sizes">, label: string, body: BodyMeasurements): boolean {
  const cloth = garment.sizes.find((s) => s.label === label)?.girths.waist, skin = body.girths.waist;
  return !!cloth && !!skin && (garment.kind === "trousers" || garment.kind === "dress") && (skin * 1.08 + 0.6) / cloth - 1 > getFabric(garment.fabricId)!.comfortStretch;
}

/** The first sentence of an answer. A size is not called free where its waistband may not be. */
export function lead(garment: Garment, body: BodyMeasurements, answer: { recommended: string | null; reasons: string[] }): string {
  const best = answer.recommended, first = answer.reasons[0] ?? "";
  return best && first === `${best} moves freely in every move we tested.` && snugWaist(garment, best, body) ? `${best} moves freely, but its waistband may feel tight when you sit.` : first;
}
