import { ClothsyError, RateLimitError, friendlyMessage } from "clothsy-ai";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { env } from "./env";
import { CallerLimit, QueueFullError, singleton } from "./limits";

/** An error whose message is safe to show to a shopper. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra: { retryAfter?: number; issues?: unknown } = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Upstream account problems are ours, not the shopper's, so they become 503 instead of 401/402. */
const CLOTHSY_STATUS: Record<string, number> = {
  INVALID_API_KEY: 503,
  INSUFFICIENT_CREDITS: 503,
  CONNECTION_ERROR: 502,
  INTERNAL_ERROR: 502,
  NOT_FOUND: 404,
};

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof QueueFullError) {
    return new ApiError(429, "RATE_LIMITED", "Lots of people are trying things on right now. Please try again shortly.", {
      retryAfter: error.retryAfter,
    });
  }
  if (error instanceof ClothsyError) {
    const message =
      error.code === "NOT_FOUND"
        ? "We couldn't find that try-on."
        : error.code === "GARMENT_REJECTED"
          ? "Virtual try-on isn't available for this item."
          : friendlyMessage(error);
    return new ApiError(CLOTHSY_STATUS[error.code] ?? error.status ?? 502, error.code, message, {
      retryAfter: error instanceof RateLimitError ? error.retryAfter : undefined,
    });
  }
  return new ApiError(500, "INTERNAL_ERROR", "Something went wrong on our side. Please try again.");
}

export function errorResponse(error: unknown): Response {
  const e = toApiError(error);
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (e.extra.retryAfter !== undefined) headers["Retry-After"] = String(Math.ceil(e.extra.retryAfter));
  return Response.json(
    { error: e.message, code: e.code, ...(e.extra.issues ? { issues: e.extra.issues } : {}) },
    { status: e.status, headers },
  );
}

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export function route<A extends unknown[]>(handler: (request: Request, ...args: A) => Promise<Response>) {
  return async (request: Request, ...args: A): Promise<Response> => {
    try {
      return await handler(request, ...args);
    } catch (error) {
      unstable_rethrow(error);
      const e = toApiError(error);
      // Only the class and code: messages from upstream could quote user input.
      if (e.status >= 500) console.error(`[api] ${e.code}`, error instanceof Error ? error.name : "unknown");
      if (e.code === "INTERNAL_ERROR" && process.env.NODE_ENV !== "production") console.error(error);
      return errorResponse(e);
    }
  };
}

/**
 * Forwarding headers can be typed in by anyone, so they count only when a known
 * proxy sets them. Otherwise all callers share one allowance.
 */
export function clientIp(request: Request): string {
  const e = env();
  const forwarded = request.headers.get("x-forwarded-for");
  // Render adds hops of its own to X-Forwarded-For, so its last entry is not the visitor.
  if (e.RENDER) return request.headers.get("cf-connecting-ip") ?? "unknown";
  if (e.VERCEL) return request.headers.get("x-real-ip") ?? "unknown";
  if (e.TRUST_PROXY) return forwarded?.split(",").at(-1)?.trim() || "unknown";
  return "unknown";
}

const HOUR = 3_600_000;

export function limitCaller(name: string, caller: string, limit: number, windowMs = HOUR): void {
  const retryAfter = singleton(`limit:${name}`, () => new CallerLimit(windowMs)).take(caller, limit);
  if (retryAfter > 0) {
    throw new ApiError(429, "TOO_MANY_REQUESTS", "You've done that a lot in a short time. Please wait a little and try again.", {
      retryAfter,
    });
  }
}

async function readLimited(request: Request, maxBytes: number): Promise<Uint8Array<ArrayBuffer>> {
  const tooLarge = () =>
    new ApiError(413, "TOO_LARGE", `That upload is too large. The limit is ${Math.round(maxBytes / 1_048_576)} MB.`);
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) throw tooLarge();
  if (!request.body) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return all;
}

export function parseWith<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  const named = parsed.error.issues.find((i) => i.path[0] === "consent" || i.path[0] === "adult");
  if (named?.path[0] === "consent") {
    throw new ApiError(403, "CONSENT_REQUIRED", "Please agree to your photo being processed before we use it.");
  }
  if (named) throw new ApiError(403, "ADULT_REQUIRED", "Please confirm that you are 18 or over.");
  const first = parsed.error.issues[0];
  throw new ApiError(400, "INVALID_REQUEST", `${first.path.join(".") || "Request"}: ${first.message}`);
}

export async function readJson<S extends z.ZodType>(request: Request, schema: S, maxBytes = 262_144): Promise<z.output<S>> {
  const bytes = await readLimited(request, maxBytes);
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new ApiError(400, "INVALID_REQUEST", "The request body must be JSON.");
  }
  return parseWith(schema, value);
}

export async function readForm(request: Request, maxBytes: number): Promise<FormData> {
  const bytes = await readLimited(request, maxBytes);
  try {
    return await new Response(bytes, {
      headers: { "Content-Type": request.headers.get("content-type") ?? "" },
    }).formData();
  } catch {
    throw new ApiError(400, "INVALID_REQUEST", "The request body must be form data.");
  }
}

export async function formFile(form: FormData, name: string): Promise<Buffer | undefined> {
  const value = form.get(name);
  if (!(value instanceof Blob) || value.size === 0) return undefined;
  return Buffer.from(await value.arrayBuffer());
}

export function formText(form: FormData, name: string): string | undefined {
  const value = form.get(name);
  return typeof value === "string" && value !== "" ? value : undefined;
}
