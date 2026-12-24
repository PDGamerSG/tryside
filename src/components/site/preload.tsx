import { preload } from "react-dom";
import type { Garment } from "@/contracts";
import { labFiles } from "@/lab/files";

/** Asks for the movement test's files with the page itself, before any script has run and ahead of the much larger 3D person. */
export function PreloadTest({ garment }: { garment: Garment }) {
  const sex = garment.sex === "m" ? "m" : "f";
  for (const url of Object.values(labFiles(garment, sex))) preload(url, { as: "fetch", crossOrigin: "anonymous", fetchPriority: "high" });
  return null;
}
