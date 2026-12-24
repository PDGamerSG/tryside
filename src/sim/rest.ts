import { ZONES, type GarmentSize, type GarmentTemplate, type Zone } from "../contracts";

/** Gap between skin and the simulated sheet, metres. */
export const THICKNESS = 0.002;

type SeamZone = "bust" | "waist" | "hip";
const TRUNK = [ZONES.indexOf("bust"), ZONES.indexOf("waist"), ZONES.indexOf("hip")];

/** Where to look, in order, when a size chart leaves a zone out. */
const NEIGHBOURS: Record<Zone, readonly Zone[]> = {
  bust: ["waist", "hip"],
  waist: ["hip", "bust"],
  hip: ["waist", "thigh", "bust"],
  thigh: ["hip", "waist"],
  upperarm: ["bust", "waist"],
  neck: ["bust", "waist"],
};

/**
 * Girth scale per zone, indexed like ZONES.
 *
 * A size chart gives the inside girth of the garment, but the sheet floats THICKNESS above the
 * skin, on a circle 2*pi*THICKNESS longer. Without adding that back, a sleeve that exactly fits
 * a 30 cm arm would read 4% strain.
 */
export function girthScales(template: GarmentTemplate, size: GarmentSize): Float64Array {
  const gapCm = 2 * Math.PI * THICKNESS * 100;
  const own = (zone: Zone): number | null => {
    const garment = size.girths[zone];
    const base = template.templateGirths[zone];
    return garment && base && garment > 0 && base > 0 ? (garment + gapCm) / base : null;
  };
  return Float64Array.from(ZONES, (zone) => {
    for (const candidate of [zone, ...NEIGHBOURS[zone]]) {
      const scale = own(candidate);
      if (scale !== null) return scale;
    }
    return 1;
  });
}

/**
 * Girth scale for trunk cloth at height y, null outside the tapes.
 *
 * One flat scale per zone would cut a jump into the garment where two zones meet: 105 cm of
 * cloth sewn to 89 cm, 2 cm lower. That step holds a thick roll above the hip. A real top is
 * sewn with straight side seams, so its girth changes evenly from one tape to the next.
 */
function seamScale(template: GarmentTemplate, girth: Float64Array, y: number): number | null {
  const { seam, templateGirths } = template;
  if (!seam) return null;
  const last = seam.y.length - 1;
  if (y <= seam.y[0] || y >= seam.y[last]) return null;
  const [lower, upper]: SeamZone[] = y < seam.tapes.waist ? ["hip", "waist"] : ["waist", "bust"];
  const t = (y - seam.tapes[lower]) / (seam.tapes[upper] - seam.tapes[lower]);
  const cm = (zone: SeamZone) => girth[ZONES.indexOf(zone)] * (templateGirths[zone] ?? 0);
  const own = cm(lower) + (cm(upper) - cm(lower)) * t;
  let k = 0;
  while (seam.y[k + 1] < y) k++;
  const s = (y - seam.y[k]) / (seam.y[k + 1] - seam.y[k]);
  return own / (seam.cm[k] + (seam.cm[k + 1] - seam.cm[k]) * s);
}

export interface RestShape {
  /** Rest length per template edge. */
  length: Float64Array;
  /** Cosine squared of the angle between the edge and the girth direction, in the rest shape. */
  girthShare: Float64Array;
}

export function restShape(template: GarmentTemplate, size: GarmentSize, targets?: Float32Array): RestShape {
  const { edges, edgeDu, edgeDv, edgeZone, positions } = template;
  const girth = girthScales(template, size);
  const along =
    size.lengthCm && template.templateLengthCm > 0
      ? size.lengthCm / template.templateLengthCm
      : targets ? carriedLength(template, targets) : 1;
  const count = edgeDu.length;
  const length = new Float64Array(count);
  const girthShare = new Float64Array(count);
  for (let e = 0; e < count; e++) {
    const y = (positions[edges[e * 2] * 3 + 1] + positions[edges[e * 2 + 1] * 3 + 1]) / 2;
    const scale = (TRUNK.includes(edgeZone[e]) ? seamScale(template, girth, y) : null) ?? girth[edgeZone[e]];
    const du = edgeDu[e] * scale;
    const dv = edgeDv[e] * along;
    let l = Math.hypot(du, dv);
    if (!(l > 1e-5)) {
      const a = edges[e * 2] * 3, b = edges[e * 2 + 1] * 3;
      l = Math.max(
        1e-4,
        Math.hypot(positions[a] - positions[b], positions[a + 1] - positions[b + 1], positions[a + 2] - positions[b + 2]),
      );
    } else {
      girthShare[e] = (du * du) / (l * l);
    }
    length[e] = l;
  }
  return { length, girthShare };
}

/**
 * With no length in the size chart, the garment is taken to be as long on this shopper as the
 * template is on the neutral body. Keeping the template's own length would bunch it up on a
 * short shopper and drag it down on a tall one.
 */
function carriedLength(template: GarmentTemplate, targets: Float32Array): number {
  const { edges, edgeDu, edgeDv, positions: p } = template;
  const span = (q: ArrayLike<number>, a: number, b: number) => Math.hypot(q[a] - q[b], q[a + 1] - q[b + 1], q[a + 2] - q[b + 2]);
  let before = 0;
  let after = 0;
  for (let e = 0; e < edgeDu.length; e++) {
    if (edgeDu[e] > 0.3 * edgeDv[e]) continue;
    const a = edges[e * 2] * 3, b = edges[e * 2 + 1] * 3;
    before += span(p, a, b);
    after += span(targets, a, b);
  }
  return before > 0 && after > 0 ? after / before : 1;
}
