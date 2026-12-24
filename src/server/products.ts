import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Garment } from "../contracts";
import { getGarment } from "@/lib/catalog";
import { fetchImage } from "./clothsy";
import { publicOrigin } from "./env";
import { ApiError } from "./http";
import { TtlStore, singleton } from "./limits";
import { MAX_INPUT_BYTES, toCleanJpeg } from "./photo";

/** Products come from our own list, so nobody can spend credits on pictures we don't sell. */
export function findGarment(id: string): Garment {
  const garment = getGarment(id);
  if (!garment) throw new ApiError(404, "GARMENT_NOT_FOUND", "We couldn't find that garment.");
  return garment;
}

export const inCatalogue = (id: string): boolean => getGarment(id) !== undefined;

/** Product photo as a clean JPEG, kept in memory for an hour. */
export function garmentPhoto(garment: Garment): Promise<Buffer> {
  const cache = singleton("garment-photos", () => new TtlStore<Promise<Buffer>>(3_600_000, 60));
  const known = cache.get(garment.imageUrl);
  if (known) return known;
  const photo = load(garment.imageUrl).then(async (bytes) => (await toCleanJpeg(bytes)).jpeg);
  cache.set(garment.imageUrl, photo);
  photo.catch(() => cache.delete(garment.imageUrl));
  return photo;
}

async function load(imageUrl: string): Promise<Buffer> {
  if (imageUrl.startsWith("https://")) return fetchImage(imageUrl, MAX_INPUT_BYTES);
  const root = path.join(/* turbopackIgnore: true */ process.cwd(), "public");
  const file = path.join(root, path.normalize(`/${imageUrl}`));
  try {
    return await readFile(/* turbopackIgnore: true */ file);
  } catch {
    // Some hosts serve public files from a CDN and leave them out of the server.
    const origin = publicOrigin();
    if (origin) return fetchImage(new URL(imageUrl, origin), MAX_INPUT_BYTES);
    throw new ApiError(502, "GARMENT_PHOTO_MISSING", "The photo for this garment is missing.");
  }
}
