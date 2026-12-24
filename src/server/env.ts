import { z } from "zod";

const optional = z.preprocess(
  (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined),
  z.string().optional(),
);
const flag = optional.transform((v) => v === "1" || v === "true");
/** A bad number falls back to the default: a typo in a limit must not take the shop down. */
const count = (fallback: number) => z.coerce.number().int().min(0).catch(fallback);
const numberOr = (fallback: number) =>
  z.preprocess((v) => (v === undefined || v === "" ? fallback : v), count(fallback));

const EnvSchema = z.object({
  CLOTHSY_API_KEY: optional,
  CLOTHSY_BASE_URL: optional,
  CLOTHSY_CREDIT_RESERVE: numberOr(2),
  TRYON_PER_IP_PER_HOUR: numberOr(20),
  ANTHROPIC_API_KEY: optional,
  CLAUDE_MODEL: optional.transform((v) => v ?? "claude-opus-5-6"),
  NEO4J_URI: optional,
  NEO4J_USERNAME: optional.transform((v) => v ?? "neo4j"),
  NEO4J_PASSWORD: optional,
  NEO4J_DATABASE: optional.transform((v) => v ?? "neo4j"),
  SARVAM_API_KEY: optional,
  TRYSIDE_API_KEYS: optional,
  TRYSIDE_PUBLIC_URL: optional,
  TRUST_PROXY: flag,
  RENDER: flag,
  RENDER_EXTERNAL_URL: optional,
  VERCEL: flag,
  VERCEL_PROJECT_PRODUCTION_URL: optional,
});

export type Env = z.infer<typeof EnvSchema>;

/** Read on every call, never at import, so a build without keys succeeds. */
export function env(): Env {
  return EnvSchema.parse(process.env);
}

export interface Features {
  clothsy: boolean;
  claude: boolean;
  neo4j: boolean;
  sarvam: boolean;
}

export function features(e: Env = env()): Features {
  return {
    clothsy: Boolean(e.CLOTHSY_API_KEY) && clothsyBaseUrl(e) !== null,
    claude: Boolean(e.ANTHROPIC_API_KEY),
    neo4j: Boolean(e.NEO4J_URI && e.NEO4J_PASSWORD),
    sarvam: Boolean(e.SARVAM_API_KEY),
  };
}

/**
 * undefined means the SDK's own default. null means the override is refused:
 * a production site must never present pictures from a stand-in server as real.
 */
export function clothsyBaseUrl(e: Env = env()): string | undefined | null {
  if (!e.CLOTHSY_BASE_URL) return undefined;
  return process.env.NODE_ENV === "production" ? null : e.CLOTHSY_BASE_URL;
}

/** Where this site's own product photos can be fetched from when the files are not on local disk. */
export function publicOrigin(e: Env = env()): string | undefined {
  if (e.TRYSIDE_PUBLIC_URL) return e.TRYSIDE_PUBLIC_URL.replace(/\/+$/, "");
  if (e.RENDER_EXTERNAL_URL) return e.RENDER_EXTERNAL_URL;
  return e.VERCEL_PROJECT_PRODUCTION_URL ? `https://${e.VERCEL_PROJECT_PRODUCTION_URL}` : undefined;
}
