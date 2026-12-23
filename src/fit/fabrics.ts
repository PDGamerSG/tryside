import type { Fabric } from "../contracts";

/**
 * Every number here is an engineering estimate for a typical shop garment, not a lab
 * measurement. Real cloth of the same name varies a lot with weave, weight and elastane.
 *
 * comfortStretch and maxStretch are strain around the body. Weight is kg per square metre.
 */
const list: Fabric[] = [
  // Knit loops open before the yarn itself has to stretch, so jersey gives easily. About 180 gsm.
  { id: "cotton-jersey", label: "Cotton jersey", comfortStretch: 0.12, maxStretch: 0.4, weight: 0.18, bend: 0.1, friction: 0.4 },
  // A plain weave with no elastane only gives through yarn crimp and a little bias.
  { id: "cotton-poplin", label: "Cotton poplin", comfortStretch: 0.02, maxStretch: 0.06, weight: 0.12, bend: 0.3, friction: 0.3 },
  // Heavy twill, about 13 oz. The weft relaxes slightly with wear.
  { id: "rigid-denim", label: "Rigid denim", comfortStretch: 0.025, maxStretch: 0.07, weight: 0.44, bend: 0.8, friction: 0.45 },
  // One to two percent elastane in the weft, which is the direction that runs around the body.
  { id: "stretch-denim", label: "Stretch denim", comfortStretch: 0.08, maxStretch: 0.25, weight: 0.36, bend: 0.6, friction: 0.45 },
  // Flax fibre barely stretches. The open weave gives a little.
  { id: "linen", label: "Linen", comfortStretch: 0.02, maxStretch: 0.05, weight: 0.17, bend: 0.4, friction: 0.35 },
  // Drapes and slides. Satin floats shift slightly but split at the seams when pulled.
  { id: "silk-satin", label: "Silk or satin", comfortStretch: 0.02, maxStretch: 0.07, weight: 0.09, bend: 0.05, friction: 0.15 },
  // Wool crimp makes suiting a little more forgiving than cotton weaves.
  { id: "wool-suiting", label: "Wool suiting", comfortStretch: 0.035, maxStretch: 0.1, weight: 0.26, bend: 0.35, friction: 0.35 },
  // Ribs fold flat like a spring, so this is meant to be worn stretched.
  { id: "rib-knit", label: "Rib knit", comfortStretch: 0.25, maxStretch: 0.7, weight: 0.24, bend: 0.12, friction: 0.45 },
];

export const FABRICS: readonly Fabric[] = list;

export function getFabric(id: string): Fabric | undefined {
  return FABRICS.find((fabric) => fabric.id === id);
}
