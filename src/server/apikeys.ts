import { createHash, timingSafeEqual } from "node:crypto";
import { env } from "./env";
import { ApiError } from "./http";

const digest = (key: string) => createHash("sha256").update(key).digest();

/**
 * TRYSIDE_API_KEYS is "store:key,store:key". A key may be given as
 * "sha256=<hex>", so the plain key never has to be on the server.
 */
function storeKeys(): { store: string; hash: Buffer }[] {
  return (env().TRYSIDE_API_KEYS ?? "").split(",").flatMap((entry) => {
    const at = entry.indexOf(":");
    const store = entry.slice(0, at).trim();
    const key = entry.slice(at + 1).trim();
    if (at < 1 || !/^[A-Za-z0-9_-]{1,40}$/.test(store)) return [];
    const hashed = /^sha256=([0-9a-f]{64})$/i.exec(key);
    if (hashed) return [{ store, hash: Buffer.from(hashed[1], "hex") }];
    // Short keys can be guessed, so they are ignored.
    return key.length >= 16 ? [{ store, hash: digest(key) }] : [];
  });
}

/** Returns the store that owns the bearer key. */
export function requireStore(request: Request): string {
  const keys = storeKeys();
  if (keys.length === 0) throw new ApiError(503, "API_OFF", "The store API is switched off on this site.");
  const given = digest(/^Bearer (\S{1,200})$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? "");
  let owner: string | null = null;
  // Every key is compared, so the time taken says nothing about which one was close.
  for (const { store, hash } of keys) if (timingSafeEqual(hash, given)) owner = store;
  if (!owner) throw new ApiError(401, "INVALID_API_KEY", "The API key is missing or wrong.");
  return owner;
}
