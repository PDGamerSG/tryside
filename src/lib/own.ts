import type { Garment } from "@/contracts";
import { call } from "./call";

type About = Pick<Garment, "title" | "kind" | "fabricId" | "color">;

let mine: { id: string; serverId?: string; photo: Blob; about: About } | undefined;

async function send(photo: Blob, about: About): Promise<string> {
  const form = new FormData();
  form.set("photo", photo, "garment.jpg");
  for (const [k, v] of Object.entries(about)) form.set(k, v);
  return (await call<{ garmentId: string }>("/api/garment/add", { method: "POST", body: form })).garmentId;
}

/** Sends the shopper's own garment photo. The movement test needs no server, so a failure here is not an error. */
export async function addOwn(photo: Blob, about: About): Promise<string> {
  const serverId = await send(photo, about).catch(() => undefined);
  const id = serverId ?? "own_local";
  mine = { id, serverId, photo, about };
  return id;
}

/** The server forgets own garments after half an hour or a restart. */
export async function resendOwn(id: string): Promise<void> {
  if (mine?.id !== id) throw new Error("We no longer have that garment photo. Please add it again.");
  mine.serverId = await send(mine.photo, mine.about);
}

/** The id the server knows a garment by. */
export const serverId = (id: string): string => (mine?.id === id && mine.serverId) || id;
