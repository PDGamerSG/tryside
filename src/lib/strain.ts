/** Cloth stretches by a few per cent, too little to see. The rings show it up to this many times larger, and the page says so. */
export const EXAGGERATED = 8;

/** Level at which a size stops being snug and starts to pull. The same line as `snugLimit` in src/fit/rate.ts. */
export const PULLS = 4 / 3;

export function strainLevel(strain: number, comfort: number, max: number) {
  return strain <= comfort ? strain / comfort : 1 + Math.min(1, (strain - comfort) / (max - comfort));
}
