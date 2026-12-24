import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Garment } from "../contracts";
import { resetSingletons } from "./limits";
import { publicOrigin } from "./env";
import { addOwnGarment, findGarment, garmentPhoto } from "./products";
import { productPhoto } from "./testing/pictures";

const at = (imageUrl: string) => ({ id: "product", imageUrl }) as Garment;
let root: string;

beforeEach(async () => {
  resetSingletons();
  root = await mkdtemp(path.join(tmpdir(), "tryside-"));
  await mkdir(path.join(root, "public/products"), { recursive: true });
  await writeFile(path.join(root, "public/products/a.jpg"), await productPhoto("#b03030"));
  await writeFile(path.join(root, "outside.jpg"), await productPhoto("#b03030"));
  vi.spyOn(process, "cwd").mockReturnValue(root);
  for (const name of ["TRYSIDE_PUBLIC_URL", "RENDER_EXTERNAL_URL", "VERCEL_PROJECT_PRODUCTION_URL"]) vi.stubEnv(name, "");
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await rm(root, { recursive: true });
});

it("reads this site's own product photos, and nothing outside public", async () => {
  expect((await garmentPhoto(at("/products/a.jpg"))).subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
  await expect(garmentPhoto(at("/../outside.jpg"))).rejects.toMatchObject({ code: "GARMENT_PHOTO_MISSING" });
});

it("finds its own address on Render, unless one is set by hand", () => {
  vi.stubEnv("RENDER_EXTERNAL_URL", "https://tryside.onrender.com");
  expect(publicOrigin()).toBe("https://tryside.onrender.com");
  vi.stubEnv("TRYSIDE_PUBLIC_URL", "https://tryside.test/");
  expect(publicOrigin()).toBe("https://tryside.test");
});

it("fetches from the public address when the file is not on disk, and retries after a failure", async () => {
  vi.stubEnv("TRYSIDE_PUBLIC_URL", "https://tryside.test/");
  const http = vi.fn<(url: URL) => Promise<Response>>();
  http.mockResolvedValueOnce(new Response("", { status: 500 }));
  http.mockResolvedValueOnce(new Response(new Uint8Array(await productPhoto("#20305a"))));
  vi.stubGlobal("fetch", http);
  await expect(garmentPhoto(at("/products/b.jpg"))).rejects.toMatchObject({ code: "IMAGE_DOWNLOAD_FAILED" });
  await garmentPhoto(at("/products/b.jpg"));
  await garmentPhoto(at("/products/b.jpg"));
  expect(http).toHaveBeenCalledTimes(2);
  expect(String(http.mock.calls[0][0])).toBe("https://tryside.test/products/b.jpg");
});

it("keeps a shopper's own garment photo ready to try on, then forgets it", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const about = { title: "Striped top", kind: "tee", color: "#b03030", fabricId: "cotton-jersey" } as const;
  const id = await addOwnGarment(await productPhoto("#b03030"), about);
  expect(await addOwnGarment(await productPhoto("#b03030"), about)).toBe(id);
  const garment = findGarment(id);
  expect(garment.title).toBe("Striped top");
  expect((await garmentPhoto(garment)).subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
  vi.setSystemTime(Date.now() + 31 * 60_000);
  expect(() => findGarment(id)).toThrow("couldn't find");
  await expect(garmentPhoto(garment)).rejects.toMatchObject({ code: "GARMENT_EXPIRED" });
  vi.useRealTimers();
});
