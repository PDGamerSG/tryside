import type { BodySex, Garment } from "@/contracts";
import { asset } from "@/lib/asset";
import { templatePath } from "@/lib/catalog";

/** The body and its moves. The rig is the skeleton and moves alone, see tools/lab/rig.mts. */
export const personFiles = (sex: BodySex) => ({
  collider: asset(`/models/${sex}.collider.json`),
  rig: asset(`/models/${sex}.rig.glb`),
});

/** What the movement test downloads. */
export const labFiles = (garment: Pick<Garment, "kind" | "cut">, sex: BodySex) => ({
  ...personFiles(sex),
  template: asset(templatePath(garment, sex)),
});
