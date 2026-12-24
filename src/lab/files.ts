import type { BodySex, Garment } from "@/contracts";
import { templatePath } from "@/lib/catalog";

/** The body and its moves. The rig is the skeleton and moves alone, see tools/lab/rig.mts. */
export const personFiles = (sex: BodySex) => ({
  collider: `/models/${sex}.collider.json`,
  rig: `/models/${sex}.rig.glb`,
});

/** What the movement test downloads. */
export const labFiles = (garment: Pick<Garment, "kind" | "cut">, sex: BodySex) => ({
  ...personFiles(sex),
  template: templatePath(garment, sex),
});
