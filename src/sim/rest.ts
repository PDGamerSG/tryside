import { ZONES, type GarmentSize, type GarmentTemplate, type Zone } from "../contracts";

/** Gap between skin and the simulated sheet, metres. */
export const THICKNESS = 0.002;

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
    const du = edgeDu[e] * girth[edgeZone[e]];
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
