import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { askClaude } from "./claude";
import { resetSingletons } from "./limits";

const reply = (text: string, stop_reason = "end_turn") =>
  Response.json({
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-6",
    content: text ? [{ type: "text", text }] : [],
    stop_reason,
    usage: { input_tokens: 1, output_tokens: 1 },
  });
const http = vi.fn<(url: unknown, init?: RequestInit) => Promise<Response>>();
const ask = (timeoutMs?: number) =>
  askClaude({ timeoutMs, schema: z.object({ n: z.number() }), system: "Count.", content: [{ type: "text", text: "x" }], effort: "low" });

beforeEach(() => {
  resetSingletons();
  http.mockReset();
  vi.stubGlobal("fetch", http);
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
  vi.stubEnv("CLAUDE_MODEL", "");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("askClaude", () => {
  it("asks for the given shape and returns it", async () => {
    http.mockResolvedValue(reply('{"n":3}'));
    expect(await ask()).toEqual({ n: 3 });
    const body = JSON.parse(String(http.mock.calls[0][1]?.body));
    expect(body).toMatchObject({ model: "claude-opus-5-6", system: "Count.", fallbacks: "default" });
    expect(body.output_config).toMatchObject({ effort: "low", format: { type: "json_schema" } });
  });

  it("asks once more when the answer has the wrong shape", async () => {
    http.mockResolvedValueOnce(reply("", "schema_enforcement_failed")).mockResolvedValueOnce(reply('{"n":4}'));
    expect(await ask()).toEqual({ n: 4 });
    http.mockResolvedValueOnce(reply('{"n":"four"}')).mockResolvedValueOnce(reply('{"n":'));
    await expect(ask()).rejects.toMatchObject({ code: "CLAUDE_FAILED" });
  });

  it("does not repeat a refusal or a bad request", async () => {
    http.mockResolvedValue(reply("", "refusal"));
    await expect(ask()).rejects.toMatchObject({ status: 502, code: "CLAUDE_FAILED" });
    expect(http).toHaveBeenCalledTimes(1);
    http.mockResolvedValue(Response.json({ type: "error", error: { type: "invalid_request_error", message: "no" } }, { status: 400 }));
    await expect(ask()).rejects.toMatchObject({ code: "CLAUDE_FAILED" });
    expect(http).toHaveBeenCalledTimes(2);
  });

  it("keeps repeats inside one time limit", async () => {
    http.mockImplementation((_, init) => new Promise((_ok, no) => init?.signal?.addEventListener("abort", () => no(new DOMException("Aborted", "AbortError")))));
    const from = performance.now();
    await expect(ask(300)).rejects.toMatchObject({ code: "CLAUDE_FAILED" });
    expect(performance.now() - from).toBeLessThan(1500);
  });

  it("is off without a key", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", " ");
    await expect(ask()).rejects.toMatchObject({ status: 503, code: "CLAUDE_OFF" });
  });
});
