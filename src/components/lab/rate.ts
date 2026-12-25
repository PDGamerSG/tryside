import type { Move } from "@/contracts";
import { getFabric } from "@/fit/fabrics";
import { rateSize } from "@/fit/rate";
import { key, useLab } from "@/lab/store";

/** The rating of any size in any move, as soon as its tightness is known. */
export function useRating() {
  const { garment, body, results, measured } = useLab();
  return (label: string, move: Move) => {
    const size = garment?.sizes.find((s) => s.label === label), fabric = garment && getFabric(garment.fabricId);
    const run = results[key(label, move)]?.summary ?? (measured[key(label, move)] && { ...measured[key(label, move)], rideUpCm: 0 });
    return garment && size && fabric && run ? rateSize(garment, size, body, fabric, [run]).moves[0] : null;
  };
}
