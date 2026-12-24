import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Garment } from "../contracts";
import { getGarment } from "@/lib/catalog";
import { fetchImage, sha256 } from "./clothsy";
import { publicOrigin } from "./env";
import { ApiError } from "./http";
import { TtlStore, singleton } from "./limits";
import { MAX_INPUT_BYTES, toCleanJpeg } from "./photo";

interface Own { garment: Garment; photo: Buffer }

const OWN_LIFE_MS = 30 * 60_000;
const own = () => singleton("own-garments", () => new TtlStore<Own>(OWN_LIFE_MS, 100));

/** Keeps a shopper's own garment photo in memory for half an hour, so it can be tried on like a product. */
export async function addOwnGarment(photo: Buffer, about: Pick<Garment, "title" | "kind" | "color" | "fabricId">): Promise<string> {
  const { jpeg } = await toCleanJpeg(photo);
  const id = `own_${sha256(`${about.kind}|${about.title}|${sha256(jpeg)}`).slice(0, 40)}`;
  own().set(id, { garment: { ...about, id, sex: "unisex", sizes: [], imageUrl: "" }, photo: jpeg });
  return id;
}

/** Products come from our own list, so nobody can spend credits by passing a picture address. */
export function findGarment(id: string): Garment {
  const garment = getGarment(id) ?? own().get(id)?.garment;
  if (!garment) throw new ApiError(404, "GARMENT_NOT_FOUND", "We couldn't find that garment.");
  return garment;
}

export const inCatalogue = (id: string): boolean => getGarment(id) !== undefined;

/** Product photo as a clean JPEG, kept in memory for an hour. */
export function garmentPhoto(garment: Garment): Promise<Buffer> {
  if (garment.id.startsWith("own_")) {
    const mine = own().get(garment.id);
    return mine ? Promise.resolve(mine.photo) : Promise.reject(new ApiError(410, "GARMENT_EXPIRED", "We no longer have that garment photo. Please add it again."));
  }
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
