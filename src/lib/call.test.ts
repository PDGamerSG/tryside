import { afterEach, expect, it, vi } from "vitest";
import { call, repairing } from "./call";
import { addOwn, resendOwn, serverId } from "./own";

const answers = (...list: [number, object][]) => {
  const sent = vi.fn(async () => {
    const [status, body] = list.shift()!;
    return Response.json(body, { status });
  });
  vi.stubGlobal("fetch", sent);
  return sent;
};
const gone = [410, { error: "Add it again.", code: "PHOTO_EXPIRED" }] as [number, object];
const about = { title: "Tee", kind: "tee", fabricId: "cotton-jersey", color: "#ffffff" } as const;

afterEach(() => vi.unstubAllGlobals());

it("sends a lost photo again and carries on", async () => {
  answers(gone, [201, { id: "t1" }]);
  const again = vi.fn(async () => {});
  expect(await repairing(() => call("/api/tryon"), { PHOTO_EXPIRED: again })).toEqual({ id: "t1" });
  expect(again).toHaveBeenCalledTimes(1);
});

it("gives up after three repairs, with the server's own words", async () => {
  const sent = answers(gone, gone, gone, gone);
  await expect(repairing(() => call("/api/tryon"), { PHOTO_EXPIRED: async () => {} })).rejects.toThrow("Add it again.");
  expect(sent).toHaveBeenCalledTimes(4);
});

it("does not repeat a refusal it cannot repair", async () => {
  const sent = answers([503, { error: "Off.", code: "TRYON_OFF" }]);
  await expect(repairing(() => call("/api/tryon"), { PHOTO_EXPIRED: async () => {} })).rejects.toThrow("Off.");
  expect(sent).toHaveBeenCalledTimes(1);
});

it("keeps an own garment usable when the first upload failed", async () => {
  answers([503, {}], [201, { garmentId: "own_abc" }]);
  const id = await addOwn(new Blob(["x"]), about);
  expect(id).toMatch(/^own_local/);
  await resendOwn(id);
  expect(serverId(id)).toBe("own_abc");
  expect(serverId("rigid-jean-f")).toBe("rigid-jean-f");
  await expect(resendOwn("own_other")).rejects.toThrow("add it again");
});

it("keeps two garments apart, whichever upload ends first", async () => {
  answers([503, {}], [503, {}], [201, { garmentId: "own_first" }]);
  const [first, second] = await Promise.all([addOwn(new Blob(["1"]), about), addOwn(new Blob(["2"]), about)]);
  await resendOwn(first);
  expect(serverId(first)).toBe("own_first");
  expect(serverId(second)).toBe(second);
});
