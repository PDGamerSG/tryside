import { afterEach, describe, expect, it, vi } from "vitest";
import type { AskClaude } from "./claude";
import { fitReport } from "./testing/report";
import { factsFrom, listen, speak, stylist } from "./voice";

const report = fitReport("jean", { sit: "hip" });
const says = (answer: string, factIds: string[], answerable = true) =>
  (async () => ({ answer, factIds, answerable })) as unknown as AskClaude;
const sitFact = factsFrom(report).find((f) => f.text.startsWith("Size M is tight at the hips when sitting"))?.id as string;
const reachFact = factsFrom(report).find((f) => f.text.includes("Size M") && f.text.includes("rises"))?.id as string;

afterEach(() => vi.unstubAllEnvs());

describe("stylist", () => {
  it("passes on an answer that rests on the report", async () => {
    const reply = await stylist("Can I sit in it?", report, "en-IN", says("Size M gets tight at the hips when you sit.", [sitFact]));
    expect(reply).toMatchObject({ source: "claude", answer: "Size M gets tight at the hips when you sit." });
    expect(reply.facts).toEqual(["Size M is tight at the hips when sitting down."]);
  });

  it("accepts Indian digits that match a fact", async () => {
    const reply = await stylist("?", report, "hi-IN", says("हाथ उठाने पर M ४ cm ऊपर जाता है।", [reachFact]));
    expect(reply).toMatchObject({ source: "claude", language: "hi-IN" });
  });

  it.each([
    ["an invented number", says("The hem rises 9 cm in size M.", [reachFact])],
    ["an invented size", says("Try XL instead.", [sitFact])],
    ["an invented source", says("It is very comfortable.", ["F999"])],
    ["no source at all", says("It is pure organic cotton.", [])],
  ])("replaces %s with the plain facts", async (_, ask) => {
    const reply = await stylist("Can I sit down in it?", report, "hi-IN", ask);
    expect(reply.source).toBe("facts");
    expect(reply.language).toBe("en-IN");
    expect(reply.answer).toContain("Size M is tight at the hips when sitting down.");
  });

  it("works without Claude and never recommends when the report does not", async () => {
    const unsure = { ...report, recommended: null };
    const reply = await stylist("Which size?", unsure, "en-IN", null);
    expect(reply.answer).toContain("No size can be recommended");
  });
});

describe("Sarvam", () => {
  it("sends the documented fields and reads the replies", async () => {
    vi.stubEnv("SARVAM_API_KEY", "test-key");
    const http = vi.fn(async (url: string | URL | Request, _init?: RequestInit) =>
      String(url).endsWith("speech-to-text")
        ? Response.json({ request_id: "1", transcript: " क्या मैं बैठ सकती हूँ ", language_code: "hi-IN" })
        : Response.json({ request_id: "2", audios: ["QUJD"] }),
    );
    const heard = await listen(new Blob(["x"], { type: "audio/webm;codecs=opus" }), "unknown", http);
    expect(heard).toEqual({ text: "क्या मैं बैठ सकती हूँ", language: "hi-IN" });
    const form = http.mock.calls[0][1]?.body as FormData;
    expect([form.get("model"), form.get("language_code"), (form.get("file") as File).type]).toEqual(["saaras:v4", "unknown", "audio/webm"]);
    expect(await speak("नमस्ते", "hi-IN", http)).toEqual({ mime: "audio/mpeg", base64: "QUJD" });
    expect(JSON.parse(http.mock.calls[1][1]?.body as string)).toMatchObject({ language_code: "hi-IN", model: "bulbul:v3" });
    expect(http.mock.calls[1][1]?.headers).toMatchObject({ "api-subscription-key": "test-key" });
  });

  it("is off without a key", async () => {
    vi.stubEnv("SARVAM_API_KEY", "");
    await expect(speak("hello", "en-IN")).rejects.toMatchObject({ status: 503, code: "VOICE_OFF" });
  });
});

it("answers about the size that was asked for, not only the recommended one", async () => {
  const report = fitReport("rigid-jean-f");
  const other = report.sizes.find((s) => s.size !== report.recommended)!;
  const reply = await stylist(`Can I sit down in size ${other.size}?`, report, "en-IN", null);
  expect(reply.answer.startsWith(`Size ${other.size} `)).toBe(true);
  expect((await stylist("Can I sit down? it's for work", report, "en-IN", null)).facts[0]).toContain("recommended");
});
