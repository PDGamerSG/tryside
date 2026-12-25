import { readFileSync } from "node:fs";
import type { Collider } from "@/body/shape";
import { getFabric } from "@/fit/fabrics";
import { getGarment } from "@/lib/catalog";
import { personFiles } from "./files";
import { measure, readSkeleton } from "./run";

export interface HipRange { size: string; standing: number; sitting: number; stretch: number }

/** Largest hip, in whole centimetres, that each size of the rigid jean serves: standing without any stretch, sitting within comfort, and sitting in stretch denim. */
export function hipRange(locate: (path: string) => string): HipRange[] {
  const jean = getGarment("rigid-jean-f")!, url = personFiles("f"), rig = readFileSync(locate(url.rig));
  const assets = { collider: JSON.parse(readFileSync(locate(url.collider), "utf8")) as Collider, skeleton: readSkeleton(rig.buffer.slice(rig.byteOffset, rig.byteOffset + rig.byteLength) as ArrayBuffer) };
  const top = jean.sizes.map((s) => ({ size: s.label, standing: 0, sitting: 0, stretch: 0 }));
  for (let hip = 82; hip <= 125; hip++) {
    const chest = 92 + (hip - 100) / 0.9, body = { sex: "f" as const, heightCm: 165, girths: { bust: chest, waist: 74 + (chest - 92) * 0.9, hip } };
    for (const r of measure({ body, kind: jean.kind, sizes: jean.sizes }, assets)) {
      if (r.move !== "sit") continue;
      const row = top.find((x) => x.size === r.size)!, need = r.zones.find((z) => z.zone === "hip")!.peak;
      if (hip + 0.6 <= jean.sizes.find((s) => s.label === r.size)!.girths.hip!) row.standing = hip;
      if (need <= getFabric("rigid-denim")!.comfortStretch) row.sitting = hip;
      if (need <= getFabric("stretch-denim")!.comfortStretch) row.stretch = hip;
    }
  }
  return top;
}
