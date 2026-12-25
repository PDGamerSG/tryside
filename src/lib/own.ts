import type { Garment } from "@/contracts";
import { call } from "./call";

type About = Pick<Garment, "title" | "kind" | "fabricId" | "color">;

const kept = new Map<string, { serverId?: string; photo: Blob; about: About }>();
let count = 0;

/** A garment whose shop gave no usable photo. It can be tested, but not tried on. */
export const NO_PHOTO = "own_no_photo";

/** Remembers a garment photo in this browser. The movement test needs no server, so it is sent only for a try-on. */
export function keepOwn(photo: Blob, about: About): string {
  const id = `own_local_${++count}`;
  kept.set(id, { photo, about });
  return id;
}

/** Sends a garment photo to the server, again if need be: it forgets them after half an hour or a restart. */
export async function sendOwn(id: string): Promise<void> {
  const mine = kept.get(id);
  if (!mine) throw new Error("We no longer have that garment photo. Please add it again.");
  const form = new FormData();
  form.set("photo", mine.photo, "garment.jpg");
  for (const [k, v] of Object.entries(mine.about)) form.set(k, v);
  mine.serverId = (await call<{ garmentId: string }>("/api/garment/add", { method: "POST", body: form })).garmentId;
}

/** Makes sure the server has the garment before a shopper's own photo is sent for it. */
export const ensureOwn = async (id: string) => { if (kept.has(id) && !kept.get(id)!.serverId) await sendOwn(id); };

/** The id the server knows a garment by. */
export const serverId = (id: string): string => kept.get(id)?.serverId ?? id;
