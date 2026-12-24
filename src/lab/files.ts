import type { BodySex, Garment } from "@/contracts";
import { templatePath } from "@/lib/catalog";

/** What the movement test downloads. The rig is the skeleton and moves alone, see tools/lab/rig.mts. */
export const labFiles = (garment: Pick<Garment, "kind" | "cut">, sex: BodySex) => ({
  collider: `/models/${sex}.collider.json`,
  rig: `/models/${sex}.rig.glb`,
  template: templatePath(garment, sex),
});
