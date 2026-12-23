import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { ClothsyGateway, type GatewayOptions } from "./clothsy";
import { toApiError } from "./http";
import { type ClothsyStub, type StubOptions, startClothsyStub } from "./testing/clothsy-stub";
import { productPhoto, shopper } from "./testing/pictures";

let person: Buffer;
let garment: Buffer;
let stub: ClothsyStub;

beforeAll(async () => {
  [person, garment] = await Promise.all([shopper("#2255aa"), productPhoto("#b03030")]);
});
afterEach(() => stub.close());

async function gateway(options: Partial<GatewayOptions> = {}, stubOptions: StubOptions = {}) {
  stub = await startClothsyStub(stubOptions);
  return new ClothsyGateway({ apiKey: stub.apiKey, baseUrl: stub.baseUrl, reserve: 2, backoffMs: [5, 10, 20], ...options });
}
const start = (g: ClothsyGateway, key: string) => g.start({ person, garment, title: "Red top", key });

describe("ClothsyGateway", () => {
  it("uploads each picture once, even when asked twice at the same moment", async () => {
    const g = await gateway();
    const [a, b] = await Promise.all([g.uploadOnce(person), g.uploadOnce(Buffer.from(person))]);
    expect(a).toBe(b);
    await start(g, "click-0001");
    await start(g, "click-0002");
    expect(stub.state.uploads).toBe(2);
    expect(stub.state.charged).toBe(2);
  });

  it("charges once for the same key", async () => {
    const g = await gateway();
    const [a, b] = await Promise.all([start(g, "same-click"), start(g, "same-click")]);
    expect(a.id).toBe(b.id);
    expect(stub.state.charged).toBe(1);
  });

  it("waits as long as Retry-After asks, then repeats with the same key", async () => {
    const g = await gateway();
    stub.refuseNext("POST /tryons", { status: 429, code: "RATE_LIMITED", retryAfter: 1 });
    await start(g, "limited-click");
    const calls = stub.calls("POST /tryons");
    expect(calls).toHaveLength(2);
    expect(calls[1].at - calls[0].at).toBeGreaterThanOrEqual(950);
    expect(calls[1].key).toBe(calls[0].key);
    expect(stub.state.charged).toBe(1);
  });

  it("passes on a long Retry-After instead of holding the shopper", async () => {
    const g = await gateway();
    stub.refuseNext("POST /tryons", { status: 429, code: "RATE_LIMITED", retryAfter: 45 });
    const error = toApiError(await start(g, "limited-click").catch((e) => e));
    expect(error).toMatchObject({ status: 429, code: "RATE_LIMITED", extra: { retryAfter: 45 } });
    // Everyone else waits too, without another call to the API.
    expect(toApiError(await start(g, "another-click").catch((e) => e))).toMatchObject({ status: 429 });
    expect(stub.calls("POST /tryons")).toHaveLength(1);
  });

  it.each([500, 502, 503])("repeats a %i with the same key", async (status) => {
    const g = await gateway();
    stub.refuseNext("POST /tryons", { status, code: "START_FAILED" });
    stub.refuseNext("POST /tryons", { status, code: "START_FAILED" });
    await start(g, "retry-click");
    expect(new Set(stub.calls("POST /tryons").map((c) => c.key)).size).toBe(1);
    expect(stub.calls("POST /tryons")).toHaveLength(3);
  });

  it.each([
    [422, "PERSON_PHOTO_REJECTED", 422, "clear, well-lit photo"],
    [422, "GARMENT_REJECTED", 422, "this item"],
    [402, "INSUFFICIENT_CREDITS", 503, "isn't available"],
    [401, "INVALID_API_KEY", 503, "isn't available"],
  ])("never repeats a %i %s", async (status, code, shown, words) => {
    const g = await gateway();
    stub.refuseNext("POST /tryons", { status, code });
    const error = toApiError(await start(g, "refused-click").catch((e) => e));
    expect(error).toMatchObject({ status: shown, code });
    expect(error.message).toContain(words);
    expect(error.message).not.toContain("Stub");
    expect(stub.calls("POST /tryons")).toHaveLength(1);
  });

  it("uploads again when the service has dropped the pictures", async () => {
    const g = await gateway();
    await start(g, "first-click");
    stub.expireImages();
    await start(g, "second-click");
    expect(stub.state.uploads).toBe(4);
    expect(stub.state.charged).toBe(2);
  });

  it("keeps the reserve, also when several start together", async () => {
    const g = await gateway({ reserve: 3 }, { credits: 5 });
    const results = await Promise.allSettled(["a", "b", "c", "d"].map((k) => start(g, `click-${k}-1234`)));
    const refused = results.filter((r) => r.status === "rejected").map((r) => toApiError(r.reason).code);
    expect(refused).toEqual(["CREDITS_RESERVED", "CREDITS_RESERVED"]);
    expect(stub.state.credits).toBe(3);
    expect(await g.canStart()).toBe(false);
  });

  it("does not leak held credits when an upload fails", async () => {
    const g = await gateway({ reserve: 0 }, { credits: 1 });
    stub.refuseNext("POST /images", { status: 422, code: "IMAGE_REJECTED" });
    await expect(start(g, "bad-upload")).rejects.toMatchObject({ code: "IMAGE_REJECTED" });
    await start(g, "good-upload");
    expect(stub.state.charged).toBe(1);
  });

  it("queues starts beyond the limit and refuses when the wait is too long", async () => {
    const g = await gateway({ startsPerMinute: 2, maxQueueMs: 1000 });
    await start(g, "click-one-1");
    await start(g, "click-two-2");
    const error = toApiError(await start(g, "click-three").catch((e) => e));
    expect(error).toMatchObject({ status: 429, code: "RATE_LIMITED" });
    expect(error.extra.retryAfter).toBeGreaterThan(50);
    expect(stub.calls("POST /tryons")).toHaveLength(2);
  });
});
