import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { env, features } from "./env";
import { ApiError } from "./http";
import { singleton } from "./limits";

export type ContentBlock = Anthropic.Beta.BetaContentBlockParam;

export interface Ask<T> {
  schema: z.ZodType<T>;
  system: string;
  content: ContentBlock[];
  effort: "low" | "medium" | "high";
  /** For the whole answer, repeats included, so a route can answer before its host cuts it off at 60 seconds. */
  timeoutMs?: number;
}

export type AskClaude = <T>(ask: Ask<T>) => Promise<T>;

/** One question, one answer in the given shape. Throws when no valid answer comes back. */
export const askClaude: AskClaude = async (ask) => {
  const e = env();
  if (!features(e).claude) throw new ApiError(503, "CLAUDE_OFF", "Photo reading is switched off on this site.");
  const client = singleton("claude", () => new Anthropic({ apiKey: e.ANTHROPIC_API_KEY, maxRetries: 1 }));
  const timeout = ask.timeoutMs ?? 45_000, signal = AbortSignal.timeout(timeout);
  // A schema miss comes back as an ordinary response, and asking again can succeed.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const reply = await client.beta.messages.parse(
        {
          model: e.CLAUDE_MODEL,
          max_tokens: 16_000,
          system: ask.system,
          messages: [{ role: "user", content: ask.content }],
          output_config: { effort: ask.effort, format: betaZodOutputFormat(ask.schema) },
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
        },
        { timeout, signal },
      );
      if (reply.stop_reason === "end_turn" && reply.parsed_output) return ask.schema.parse(reply.parsed_output);
      if (reply.stop_reason === "refusal") break;
    } catch (error) {
      if (error instanceof Anthropic.APIError) {
        console.error("[claude]", error.status ?? "no response", error.name);
        break;
      }
    }
  }
  throw new ApiError(502, "CLAUDE_FAILED", "We couldn't read that just now. Please try again.");
};

export function imageBlock(jpeg: Buffer): ContentBlock {
  return { type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpeg.toString("base64") } };
}

/** Marks text that came from a shopper or a store, and keeps it from closing its own marker. */
export function untrusted(label: string, text: string): ContentBlock {
  return { type: "text", text: `<${label}>\n${text.replace(/[<>]/g, " ")}\n</${label}>` };
}
