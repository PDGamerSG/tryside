import { afterEach, expect, it, vi } from "vitest";
import { call, repairing } from "./call";
import { ensureOwn, keepOwn, sendOwn, serverId } from "./own";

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

it("sends an own garment only when a try-on needs it, and once", async () => {
  const sent = answers([201, { garmentId: "own_abc" }], [201, { garmentId: "own_again" }]);
  const id = keepOwn(new Blob(["x"]), about);
  expect(sent).not.toHaveBeenCalled();
  expect(serverId(id)).toBe(id);
  await ensureOwn(id);
  await ensureOwn(id);
  expect(sent).toHaveBeenCalledTimes(1);
  expect(serverId(id)).toBe("own_abc");
  await sendOwn(id);
  expect(serverId(id)).toBe("own_again");
});

it("leaves garments from our own list alone", async () => {
  const sent = answers();
  await ensureOwn("rigid-jean-f");
  expect(sent).not.toHaveBeenCalled();
  expect(serverId("rigid-jean-f")).toBe("rigid-jean-f");
  await expect(sendOwn("own_other")).rejects.toThrow("add it again");
});

it("keeps two garments apart, whichever upload ends first", async () => {
  answers([503, {}], [201, { garmentId: "own_second" }]);
  const [first, second] = [keepOwn(new Blob(["1"]), about), keepOwn(new Blob(["2"]), about)];
  await expect(ensureOwn(first)).rejects.toThrow("Something went wrong");
  await ensureOwn(second);
  expect(serverId(first)).toBe(first);
  expect(serverId(second)).toBe("own_second");
});
