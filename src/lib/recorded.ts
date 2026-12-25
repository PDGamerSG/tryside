import data from "@/data/recorded.json";

export interface Recorded { src: string; seconds: number; date: string; width: number; height: number }

/** A real try-on made earlier with tools/proof, for a visitor without a photo. There is none until one has been run. */
export function recorded(garmentId: string): Recorded | null {
  const r = (data as Record<string, Omit<Recorded, "src">>)[garmentId];
  return r ? { ...r, src: `/recorded/${garmentId}.jpg` } : null;
}
