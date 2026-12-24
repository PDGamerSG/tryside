import { randomUUID } from "node:crypto";
import { type IncomingMessage, type ServerResponse, createServer } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * Stand-in for the Clothsy API, built from its public documentation. For tests
 * only: the app itself refuses to use another server in production.
 */
export interface StubOptions {
  credits?: number;
  startsPerMinute?: number;
  /** Status checks that answer "pending" before the try-on finishes. */
  pendingPolls?: number;
  /** Makes the finished picture. By default the person photo comes back unchanged. */
  render?: (person: Buffer, garment: Buffer) => Promise<Buffer> | Buffer;
  /** What GET /tryons/{id} ends with. */
  outcome?: "success" | "failed";
}

interface Job {
  id: string;
  status: "pending" | "success" | "failed";
  polls: number;
  person: Buffer;
  garment: Buffer;
  picture?: Buffer;
}

interface Refusal {
  status: number;
  code: string;
  retryAfter?: number;
}

const KEY = "clothsy_test_stub";

export async function startClothsyStub(options: StubOptions = {}) {
  const images = new Map<string, { bytes: Buffer; expiresAt: number }>();
  const jobs = new Map<string, Job>();
  const byKey = new Map<string, string>();
  const refusals: { path: string; refusal: Refusal }[] = [];
  let starts: number[] = [];
  const state = {
    credits: options.credits ?? 20,
    charged: 0,
    uploads: 0,
    calls: [] as { method: string; path: string; at: number; key?: string; body?: Record<string, unknown> }[],
    options,
  };
  let origin = "";

  const server = createServer((req, res) => {
    handle(req, res).catch(() => fail(res, { status: 500, code: "INTERNAL_ERROR" }));
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", origin);
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks);
    const method = req.method ?? "GET";

    const picture = /^\/i\/(.+)$/.exec(url.pathname);
    if (picture) {
      const bytes = jobs.get(picture[1])?.picture;
      if (!bytes) return fail(res, { status: 404, code: "NOT_FOUND" });
      res.writeHead(200, { "Content-Type": "image/jpeg" }).end(bytes);
      return;
    }

    const path = url.pathname.replace(/^\/api\/v1/, "");
    const key = req.headers["idempotency-key"] as string | undefined;
    const isJson = req.headers["content-type"]?.includes("json");
    const body = isJson && raw.length ? (JSON.parse(raw.toString()) as Record<string, unknown>) : undefined;
    state.calls.push({ method, path, at: Date.now(), key, body });

    if (req.headers.authorization !== `Bearer ${KEY}`) return fail(res, { status: 401, code: "INVALID_API_KEY" });
    const planned = refusals.findIndex((r) => r.path === `${method} ${path}`);
    if (planned >= 0) return fail(res, refusals.splice(planned, 1)[0].refusal);

    if (path === "/account" && method === "GET") return send(res, 200, { credits: state.credits });

    if (path === "/images" && method === "POST") {
      const form = await new Response(raw, {
        headers: { "Content-Type": req.headers["content-type"] ?? "" },
      }).formData();
      const file = form.get("file");
      if (!(file instanceof Blob)) return fail(res, { status: 400, code: "UNSUPPORTED_IMAGE" });
      const bytes = Buffer.from(await file.arrayBuffer());
      if (bytes.length > 4 * 1024 * 1024) return fail(res, { status: 413, code: "IMAGE_TOO_LARGE" });
      const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
      const png = bytes[0] === 0x89 && bytes[1] === 0x50;
      if (!jpeg && !png) return fail(res, { status: 400, code: "UNSUPPORTED_IMAGE" });
      state.uploads++;
      const id = `img_${randomUUID()}`;
      const expiresAt = Date.now() + 24 * 3_600_000;
      images.set(id, { bytes, expiresAt });
      return send(res, 201, { id, expiresAt: new Date(expiresAt).toISOString() });
    }

    if ((path === "/tryons" || path === "/tryons/sync") && method === "POST") {
      const made = start(key, body ?? {});
      if ("code" in made) return fail(res, made);
      if (path === "/tryons/sync") {
        await finish(made);
        return send(res, 200, show(made));
      }
      return send(res, 202, { id: made.id, status: made.status, pollUrl: `/api/v1/tryons/${made.id}` });
    }

    const one = /^\/tryons\/([^/]+)$/.exec(path);
    if (one && method === "GET") {
      const job = jobs.get(decodeURIComponent(one[1]));
      if (!job) return fail(res, { status: 404, code: "NOT_FOUND" });
      if (job.status === "pending" && job.polls++ >= (state.options.pendingPolls ?? 0)) await finish(job);
      return send(res, 200, show(job));
    }
    if (["/account", "/images", "/tryons", "/tryons/sync"].includes(path)) {
      return fail(res, { status: 405, code: "METHOD_NOT_ALLOWED" });
    }
    return fail(res, { status: 404, code: "NOT_FOUND" });
  }

  function start(key: string | undefined, body: Record<string, unknown>): Job | Refusal {
    if (!key || !/^[A-Za-z0-9_-]{8,128}$/.test(key)) return { status: 400, code: "MISSING_IDEMPOTENCY_KEY" };
    const earlier = jobs.get(byKey.get(key) ?? "");
    if (earlier) return earlier;
    if (body.consent !== true) return { status: 403, code: "CONSENT_REQUIRED" };
    const now = Date.now();
    starts = starts.filter((t) => t > now - 60_000);
    if (starts.length >= (state.options.startsPerMinute ?? 12)) {
      return { status: 429, code: "RATE_LIMITED", retryAfter: Math.ceil((starts[0] + 60_000 - now) / 1000) };
    }
    const person = image(body, "person");
    if ("code" in person) return person;
    const garment = image(body, "garment");
    if ("code" in garment) return garment;
    if (state.credits < 1) return { status: 402, code: "INSUFFICIENT_CREDITS" };
    starts.push(now);
    state.credits--;
    state.charged++;
    const job: Job = { id: randomUUID(), status: "pending", polls: 0, person: person.bytes, garment: garment.bytes };
    jobs.set(job.id, job);
    byKey.set(key, job.id);
    return job;
  }

  function image(body: Record<string, unknown>, who: "person" | "garment"): { bytes: Buffer } | Refusal {
    const id = body[`${who}ImageId`];
    const url = body[`${who}ImageUrl`];
    if ((id === undefined) === (url === undefined)) return { status: 400, code: "INVALID_IMAGE_URL" };
    if (url !== undefined) {
      return String(url).startsWith("https://") ? { bytes: Buffer.alloc(0) } : { status: 400, code: "INVALID_IMAGE_URL" };
    }
    const known = images.get(String(id));
    return known && known.expiresAt > Date.now() ? known : { status: 400, code: "INVALID_IMAGE_ID" };
  }

  async function finish(job: Job): Promise<void> {
    if (job.status !== "pending") return;
    if (state.options.outcome === "failed") {
      job.status = "failed";
      state.credits++;
      state.charged--;
      return;
    }
    job.picture = await (state.options.render?.(job.person, job.garment) ?? job.person);
    job.status = "success";
  }

  const show = (job: Job) => ({
    id: job.id,
    status: job.status,
    resultUrl: job.status === "success" ? `${origin}/i/${job.id}` : null,
    ...(job.status === "failed" ? { message: "That try-on did not finish. Your credit has been returned." } : {}),
  });

  function send(res: ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  }

  function fail(res: ServerResponse, { status, code, retryAfter }: Refusal): void {
    if (retryAfter !== undefined) res.setHeader("Retry-After", String(retryAfter));
    send(res, status, { error: `Stub refused: ${code}`, code });
  }

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    apiKey: KEY,
    baseUrl: `${origin}/api/v1`,
    state,
    /** The next matching request gets this answer, once. Example path: "POST /tryons". */
    refuseNext: (path: string, refusal: Refusal) => refusals.push({ path, refusal }),
    /** As if 24 hours had passed for every uploaded picture. */
    expireImages: () => images.clear(),
    calls: (path: string) => state.calls.filter((c) => `${c.method} ${c.path}` === path),
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

export type ClothsyStub = Awaited<ReturnType<typeof startClothsyStub>>;
