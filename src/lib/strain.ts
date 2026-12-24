/** Cloth stretches by a few per cent, too little to see. The rings show it this many times larger, and the page says so. */
export const EXAGGERATED = 8;

export function strainLevel(strain: number, comfort: number, max: number) {
  return strain <= comfort ? strain / comfort : 1 + Math.min(1, (strain - comfort) / (max - comfort));
}
