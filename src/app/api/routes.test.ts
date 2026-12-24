import { createHash } from "node:crypto";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Garment } from "@/contracts";
import { resetSingletons } from "@/server/limits";
import { type ClothsyStub, type StubOptions, startClothsyStub } from "@/server/testing/clothsy-stub";
import { productPhoto, shopper } from "@/server/testing/pictures";
import { fitReport } from "@/server/testing/report";
import * as garmentRead from "./garment/read/route";
import * as garmentReady from "./garment/ready/route";
import * as insights from "./insights/route";
import * as outfit from "./outfit/route";
import * as photo from "./photo/route";
import * as status from "./status/route";
import * as tryonStart from "./tryon/route";
import * as tryonGet from "./tryon/[id]/route";
import * as fit from "./v1/fit/route";
import * as voice from "./voice/route";

const RED = "#b03030";
const NAVY = "#20305a";

vi.mock("@/lib/catalog", () => {
  const make = (id: string, kind: Garment["kind"], color: string): Garment => ({
    id,
    title: `Test ${id}`,
    kind,
    sex: "f",
    fabricId: kind === "trousers" ? "rigid-denim" : "cotton-jersey",
    sizes: [
      { label: "S", girths: { bust: 90, hip: 95 } },
      { label: "M", girths: { bust: 96, hip: 101 } },
    ],
    imageUrl: `https://shop.test/${id}.jpg`,
    color,
  });
  const all = [make("red-top", "tee", "#b03030"), make("navy-trousers", "trousers", "#20305a")];
  return { GARMENTS: all, getGarment: (id: string) => all.find((g) => g.id === id) };
});

let stub: ClothsyStub | undefined;
const realFetch = globalThis.fetch;

/** The stub "wears" a garment by repainting the top or the legs in its colour. */
const wear: StubOptions["render"] = async (person, garment) => {
  const { data } = await sharp(garment).extract({ left: 240, top: 240, width: 20, height: 20 }).resize(1, 1).raw().toBuffer({ resolveWithObject: true });
  const isTop = data[0] > data[2];
  const patch = isTop ? { left: 180, top: 230, width: 240, height: 280 } : { left: 200, top: 510, width: 200, height: 330 };
  const paint = await sharp({
    create: { width: patch.width, height: patch.height, channels: 3, background: { r: data[0], g: data[1], b: data[2] } },
  })
    .png()
    .toBuffer();
  return sharp(person).composite([{ input: paint, left: patch.left, top: patch.top }]).jpeg({ quality: 95 }).toBuffer();
};

async function withClothsy(options: StubOptions = {}) {
  stub = await startClothsyStub({ render: wear, ...options });
  vi.stubEnv("CLOTHSY_API_KEY", stub.apiKey);
  vi.stubEnv("CLOTHSY_BASE_URL", stub.baseUrl);
  return stub;
}

beforeEach(() => {
  resetSingletons();
  for (const name of [
    "CLOTHSY_API_KEY", "CLOTHSY_BASE_URL", "ANTHROPIC_API_KEY", "NEO4J_URI", "NEO4J_PASSWORD", "SARVAM_API_KEY", "TRYSIDE_API_KEYS",
    "TRUST_PROXY", "RENDER", "VERCEL", "TRYON_PER_IP_PER_HOUR", "CLOTHSY_CREDIT_RESERVE",
  ]) {
    vi.stubEnv(name, "");
  }
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("https://shop.test/")) {
      return new Response(new Uint8Array(await productPhoto(url.includes("red") ? RED : NAVY)));
    }
    if (!url.startsWith("http://127.0.0.1:")) throw new Error(`Test tried to reach ${url}`);
    return realFetch(input, init);
  });
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await stub?.close();
  stub = undefined;
});

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
const get = (path: string, headers: Record<string, string> = {}) => new Request(`http://localhost${path}`, { headers });
const formOf = (path: string, fields: Record<string, string | Blob | undefined>) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) form.append(k, v);
  return new Request(`http://localhost${path}`, { method: "POST", body: form });
};
const read = async (response: Response) => ({ status: response.status, headers: response.headers, body: await response.json() });

const picture = async (top = "#5a8a5a") => new Blob([new Uint8Array(await shopper(top))], { type: "image/jpeg" });
const sendPhoto = async (over: Record<string, string | Blob | undefined> = {}) =>
  read(await photo.POST(formOf("/api/photo", { photo: await picture(), consent: "true", adult: "true", garmentId: "red-top", ...over })));
const agreed = { consent: true, adult: true };
const poll = async (id: string, wait?: number) =>
  read(await tryonGet.GET(get(`/api/tryon/${id}${wait ? `?wait=${wait}` : ""}`), { params: Promise.resolve({ id }) }));
const press = async (photoId: string, garmentId = "red-top", requestId = "click-12345") =>
  read(await tryonStart.POST(post("/api/tryon", { ...agreed, photoId, garmentId, requestId })));

describe("without any keys", () => {
  it("says what is off and shows no picture", async () => {
    const s = await read(await status.GET(get("/api/status")));
    expect(s.body.tryon).toEqual({ on: false, state: "off", testServer: false });
    expect(s.body.graph).toEqual({ on: false, store: "memory" });
    expect(await sendPhoto()).toMatchObject({ status: 503, body: { code: "TRYON_OFF" } });
    expect(await press(`ph_${"0".repeat(64)}`)).toMatchObject({ status: 503, body: { code: "TRYON_OFF" } });
    expect(await poll("7f3c2a9e")).toMatchObject({ status: 503, body: { code: "TRYON_OFF" } });
  });

  it("refuses a stand-in server in production", async () => {
    await withClothsy();
    vi.stubEnv("NODE_ENV", "production");
    expect((await read(await status.GET(get("/api/status")))).body.tryon.on).toBe(false);
    expect(await sendPhoto()).toMatchObject({ status: 503, body: { code: "TRYON_OFF" } });
    expect(stub?.state.calls).toHaveLength(0);
  });

  it("still reads a pasted size chart, and says photo reading is off", async () => {
    const chartText = "Garment measurements cm\nSize,Chest\nM,100";
    const ok = await read(await garmentRead.POST(formOf("/api/garment/read", { chartText, kind: "tee" })));
    expect(ok).toMatchObject({ status: 200, body: { garment: { sizes: [{ label: "M", girths: { bust: 100 } }] } } });
    const off = await read(await garmentRead.POST(formOf("/api/garment/read", { photo: await picture() })));
    expect(off).toMatchObject({ status: 503, body: { code: "CLAUDE_OFF" } });
  });
});

describe("photo", () => {
  it("sends nothing before consent and age are confirmed", async () => {
    const s = await withClothsy();
    expect(await sendPhoto({ consent: undefined })).toMatchObject({ status: 403, body: { code: "CONSENT_REQUIRED" } });
    expect(await sendPhoto({ adult: "false" })).toMatchObject({ status: 403, body: { code: "ADULT_REQUIRED" } });
    const direct = post("/api/tryon", { photoId: `ph_${"0".repeat(64)}`, garmentId: "red-top", requestId: "click-12345", adult: true });
    expect(await read(await tryonStart.POST(direct))).toMatchObject({ status: 403, body: { code: "CONSENT_REQUIRED" } });
    expect(s.state.calls).toHaveLength(0);
  });

  it("stops an unusable photo before it is uploaded", async () => {
    const s = await withClothsy();
    const dark = await sharp(await shopper("#5a8a5a")).linear(0.1, 0).jpeg().toBuffer();
    const refused = await sendPhoto({ photo: new Blob([new Uint8Array(dark)]) });
    expect(refused).toMatchObject({ status: 422, body: { code: "PHOTO_NOT_USABLE" } });
    expect(refused.body.error).toContain("too dark");
    expect(refused.body.issues[0].code).toBe("TOO_DARK");
    expect(s.state.uploads).toBe(0);
  });
});

describe("try-on", () => {
  it("runs from photo to checked picture with timings", async () => {
    const s = await withClothsy();
    const p = await sendPhoto();
    expect(p.status).toBe(201);
    const started = await press(p.body.photoId);
    expect(started).toMatchObject({ status: 202, body: { status: "pending", garmentId: "red-top", verify: null, testServer: true } });

    const done = await poll(started.body.id);
    expect(done.body).toMatchObject({ status: "success", verifyStatus: "running" });
    expect(done.body.resultUrl).toContain("/i/");
    expect(done.body.label).toContain("AI-generated");
    const checked = await poll(started.body.id, 10);
    expect(checked.body.verifyStatus).toBe("done");
    expect(checked.body.verify).toMatchObject({ verdict: "match", details: null });
    const t = checked.body.timings;
    for (const key of ["uploadMs", "prepareMs", "queueMs", "startMs", "firstPollMs", "finishedMs"]) expect(t[key]).toBeGreaterThanOrEqual(0);
    expect(t.finishedMs).toBeGreaterThanOrEqual(t.startMs);
    expect(t.polls).toBe(1);

    const create = s.calls("POST /tryons")[0].body as Record<string, unknown>;
    expect(create).toMatchObject({ consent: true, title: "Test red-top" });
    const report = await read(await status.GET(get("/api/status")));
    expect(report.body.latency.samples).toBe(1);
    expect(JSON.stringify(report.body)).not.toContain(s.apiKey);
  });

  it("charges once for a double click, and again for a new click", async () => {
    const s = await withClothsy();
    const { photoId } = (await sendPhoto()).body;
    const [a, b] = await Promise.all([press(photoId), press(photoId)]);
    expect(a.body.id).toBe(b.body.id);
    expect(s.calls("POST /tryons")).toHaveLength(1);
    // After a restart this server has forgotten the click, but the key is the same.
    const again = (await sendPhoto()).body.photoId;
    resetSingletons();
    await sendPhoto();
    expect((await press(again)).body.id).toBe(a.body.id);
    expect(s.state.charged).toBe(1);
    await press(photoId, "red-top", "another-click");
    expect(s.state.charged).toBe(2);
  });

  it("does not hand one shopper's try-on to another who reuses the request id", async () => {
    await withClothsy();
    const mine = (await sendPhoto()).body.photoId;
    const theirs = (await sendPhoto({ photo: await picture("#707070") })).body.photoId;
    expect((await press(mine)).body.id).not.toBe((await press(theirs)).body.id);
  });

  it("holds a waiting request until the picture is there", async () => {
    await withClothsy({ pendingPolls: 1 });
    const { id } = (await press((await sendPhoto()).body.photoId)).body;
    const done = await poll(id, 10);
    expect(done.body.status).toBe("success");
    expect(done.body.timings.polls).toBe(2);
  });

  it("reports a failed try-on kindly", async () => {
    const s = await withClothsy({ outcome: "failed" });
    const { id } = (await press((await sendPhoto()).body.photoId)).body;
    expect((await poll(id, 5)).body).toMatchObject({
      status: "failed",
      resultUrl: null,
      message: "We couldn't create your try-on. Please try another photo.",
      verify: null,
      verifyStatus: "unavailable",
    });
    expect(s.state.credits).toBe(20);
  });

  it("passes on a rate limit with Retry-After", async () => {
    const s = await withClothsy();
    const { photoId } = (await sendPhoto()).body;
    s.refuseNext("POST /tryons", { status: 429, code: "RATE_LIMITED", retryAfter: 40 });
    const limited = await press(photoId);
    expect(limited).toMatchObject({ status: 429, body: { code: "RATE_LIMITED" } });
    expect(limited.headers.get("retry-after")).toBe("40");
  });

  it("limits each address when a proxy reports it, and ignores made-up ones otherwise", async () => {
    await withClothsy();
    vi.stubEnv("TRYON_PER_IP_PER_HOUR", "1");
    const { photoId } = (await sendPhoto()).body;
    const from = async (requestId: string, forwarded: string) =>
      (await tryonStart.POST(post("/api/tryon", { ...agreed, photoId, garmentId: "red-top", requestId }, { "x-forwarded-for": forwarded }))).status;
    expect(await from("click-aaaa1", "1.1.1.1")).toBe(202);
    expect(await from("click-aaaa2", "2.2.2.2")).toBe(429);
    vi.stubEnv("TRUST_PROXY", "1");
    expect(await from("click-aaaa3", "9.9.9.9, 3.3.3.3")).toBe(202);
    expect(await from("click-aaaa4", "8.8.8.8, 3.3.3.3")).toBe(429);
  });

  it("limits each visitor separately on Render, whatever they put in X-Forwarded-For", async () => {
    await withClothsy();
    vi.stubEnv("TRYON_PER_IP_PER_HOUR", "1");
    vi.stubEnv("RENDER", "true");
    const { photoId } = (await sendPhoto()).body;
    const from = async (requestId: string, visitor: string, forwarded: string) =>
      (await tryonStart.POST(post("/api/tryon", { ...agreed, photoId, garmentId: "red-top", requestId }, { "cf-connecting-ip": visitor, "x-forwarded-for": forwarded }))).status;
    expect(await from("click-bbbb1", "1.1.1.1", "1.1.1.1, 10.0.0.1")).toBe(202);
    expect(await from("click-bbbb2", "2.2.2.2", "2.2.2.2, 10.0.0.1")).toBe(202);
    expect(await from("click-bbbb3", "1.1.1.1", "7.7.7.7, 10.0.0.2")).toBe(429);
  });

  it("refuses unknown garments, forgotten photos and spent credits", async () => {
    await withClothsy({ credits: 2 });
    const { photoId } = (await sendPhoto()).body;
    expect(await press(photoId, "https://evil.test/x.jpg")).toMatchObject({ status: 400, body: { code: "INVALID_REQUEST" } });
    expect(await press(photoId, "not-ours")).toMatchObject({ status: 404, body: { code: "GARMENT_NOT_FOUND" } });
    expect(await press(`ph_${"0".repeat(64)}`)).toMatchObject({ status: 410, body: { code: "PHOTO_EXPIRED" } });
    expect(await press(photoId)).toMatchObject({ status: 503, body: { code: "CREDITS_RESERVED" } });
    expect((await read(await status.GET(get("/api/status")))).body.tryon.state).toBe("out-of-credits");
    expect(stub?.state.charged).toBe(0);
  });

  it("still answers after a restart, without claiming a check it could not do", async () => {
    await withClothsy();
    const { id } = (await press((await sendPhoto()).body.photoId)).body;
    resetSingletons();
    expect((await poll(id)).body).toMatchObject({ status: "success", timings: null, verify: null, verifyStatus: "unavailable" });
    expect(await poll("no-such-id")).toMatchObject({ status: 404, body: { code: "NOT_FOUND" } });
  });
});

describe("sending a product picture early", () => {
  const ready = async (garmentId: string) => read(await garmentReady.POST(post("/api/garment/ready", { garmentId })));

  it("uploads the garment and nothing about the shopper, and only once", async () => {
    const s = await withClothsy();
    expect((await ready("red-top")).status).toBe(202);
    await vi.waitFor(() => expect(s.state.uploads).toBe(1));
    await ready("red-top");
    const { photoId } = (await sendPhoto()).body;
    expect(s.state.uploads).toBe(2);
    expect((await press(photoId)).status).toBe(202);
    expect(s.state.uploads).toBe(2);
  });

  it("does nothing for other garments or without a key", async () => {
    expect((await ready("red-top")).status).toBe(503);
    const s = await withClothsy();
    expect((await ready("own_123")).status).toBe(400);
    expect(s.state.uploads).toBe(0);
  });
});

describe("a try-on started by another server", () => {
  it("waits between checks instead of answering at once, over and over", async () => {
    const s = await withClothsy({ pendingPolls: 1 });
    const { id } = (await press((await sendPhoto()).body.photoId)).body;
    resetSingletons();
    const { body } = await poll(id, 5);
    expect(body).toMatchObject({ status: "success", timings: null, verifyStatus: "unavailable" });
    const checks = s.state.calls.filter((c) => c.path === `/tryons/${id}`);
    expect(checks).toHaveLength(2);
    expect(checks[1].at - checks[0].at).toBeGreaterThan(2000);
  });
});

describe("outfit", () => {
  it("puts the second garment on the first result", async () => {
    const s = await withClothsy();
    const first = (await press((await sendPhoto()).body.photoId)).body.id;
    const next = { ...agreed, tryonId: first, garmentId: "navy-trousers", requestId: "outfit-click" };
    await poll(first, 5);
    const second = await read(await outfit.POST(post("/api/outfit", next)));
    expect(second.status).toBe(202);
    await poll(second.body.id, 5);
    const done = (await poll(second.body.id, 10)).body;
    expect(done.verify.verdict).toBe("match");
    const pixels = await sharp(Buffer.from(await (await fetch(done.resultUrl)).arrayBuffer())).raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => [...pixels.data.subarray((y * 600 + x) * 3, (y * 600 + x) * 3 + 3)];
    expect(at(300, 400)[0]).toBeGreaterThan(150); // red top kept
    expect(at(300, 700)[2]).toBeGreaterThan(75); // navy legs added
    expect(s.state.charged).toBe(2);
  });

  it("waits for the first garment", async () => {
    await withClothsy({ pendingPolls: 9 });
    const { id } = (await press((await sendPhoto()).body.photoId)).body;
    const early = post("/api/outfit", { ...agreed, tryonId: id, garmentId: "navy-trousers", requestId: "outfit-click" });
    expect(await read(await outfit.POST(early))).toMatchObject({ status: 409, body: { code: "TRYON_NOT_READY" } });
  });
});

describe("insights", () => {
  const body = { sex: "f", heightCm: 167.5, girths: { hip: 101.3 } };
  const ask = async (extra: object = {}) =>
    read(await insights.POST(post("/api/insights", { garmentId: "navy-trousers", body, ...extra })));

  it("saves outcomes and answers from groups of bodies", async () => {
    expect((await ask()).body).toMatchObject({ samples: 0, enough: false, trouble: [], recorded: false });
    const report = fitReport("navy-trousers", { sit: "hip" });
    for (const reportId of ["report-001", "report-002", "report-003", "report-003"]) await ask({ report, reportId });
    const { body: found } = await ask();
    expect(found).toMatchObject({ samples: 3, enough: true, store: "memory", band: { heightFrom: 160, girthFrom: 100 } });
    expect(found.trouble[0]).toEqual({ zone: "hip", move: "sit", failures: 3, share: 1 });
    expect(JSON.stringify(found)).not.toMatch(/167\.5|101\.3/);
  });

  it("refuses half a report, a wrong garment and a missing measurement", async () => {
    expect((await ask({ report: fitReport("navy-trousers") })).status).toBe(400);
    expect((await ask({ report: fitReport("red-top"), reportId: "report-001" })).status).toBe(400);
    expect((await ask({ body: { ...body, girths: {} } })).body.code).toBe("MEASUREMENT_MISSING");
  });
});

describe("voice", () => {
  it("answers typed questions from the report alone, with every key missing", async () => {
    const report = JSON.stringify(fitReport("navy-trousers", { sit: "hip" }));
    const reply = await read(await voice.POST(formOf("/api/voice", { text: "Can I sit?", report })));
    expect(reply.body).toMatchObject({ source: "facts", audio: null });
    expect(reply.body.answer).toContain("tight at the hips when sitting down");
    const spoken = new Blob(["x"], { type: "audio/webm" });
    expect(await read(await voice.POST(formOf("/api/voice", { audio: spoken, report })))).toMatchObject({ status: 503, body: { code: "VOICE_OFF" } });
    expect((await voice.POST(formOf("/api/voice", { text: "Hi", report: "{}" }))).status).toBe(400);
  });
});

describe("store API", () => {
  const garment = { id: "sku-1", title: "Store jean", kind: "trousers", fabricId: "rigid-denim" };
  const acme = { Authorization: "Bearer acme-secret-key-123" };
  const other = { Authorization: "Bearer other-secret-key-456" };
  const save = async (headers: Record<string, string>, over: object = {}) =>
    read(await fit.POST(post("/api/v1/fit", { id: "rating-0001", garment, report: fitReport("sku-1"), ...over }, headers)));

  it("needs a right key", async () => {
    expect(await save(acme)).toMatchObject({ status: 503, body: { code: "API_OFF" } });
    vi.stubEnv("TRYSIDE_API_KEYS", "acme:acme-secret-key-123,weak:short");
    for (const headers of [{}, { Authorization: "Bearer wrong" }, { Authorization: "Bearer short" }, { Authorization: "acme-secret-key-123" }]) {
      expect(await save(headers as Record<string, string>)).toMatchObject({ status: 401, body: { code: "INVALID_API_KEY" } });
    }
    expect((await save(acme)).status).toBe(201);
  });

  it("saves, repeats safely, fetches and keeps stores apart", async () => {
    const hash = createHash("sha256").update("other-secret-key-456").digest("hex");
    vi.stubEnv("TRYSIDE_API_KEYS", `acme:acme-secret-key-123, other:sha256=${hash}`);
    const body = { sex: "f", heightCm: 167.5, girths: { hip: 101.3 } };
    const first = await save(acme, { body });
    expect(first.body).toMatchObject({ id: "rating-0001", countedInInsights: true });
    expect((await save(acme, { body })).body.savedAt).toBe(first.body.savedAt);

    const one = await read(await fit.GET(get("/api/v1/fit?id=rating-0001", acme)));
    expect(one.body).toMatchObject({ garment, report: { recommended: "M" } });
    expect(JSON.stringify(one.body)).not.toMatch(/167|101\.3/);
    const list = await read(await fit.GET(get("/api/v1/fit?garmentId=sku-1", acme)));
    expect(list.body.ratings).toHaveLength(1);

    expect((await fit.GET(get("/api/v1/fit?id=rating-0001", other))).status).toBe(404);
    expect((await read(await fit.GET(get("/api/v1/fit?garmentId=sku-1", other)))).body.ratings).toEqual([]);
    expect((await fit.GET(get("/api/v1/fit", acme))).status).toBe(400);
    expect((await save(acme, { report: fitReport("sku-2") })).status).toBe(400);
  });
});
