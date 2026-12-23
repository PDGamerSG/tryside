import { createHash } from "node:crypto";
import { Clothsy, ClothsyError, RateLimitError, type ImageSource, type TryOn } from "clothsy-ai";
import { clothsyBaseUrl, env, features } from "./env";
import { ApiError } from "./http";
import { SlotQueue, TtlStore, singleton, sleep } from "./limits";

const HOUR = 3_600_000;
const IMAGE_ID_LIFE_MS = 23 * HOUR;
/** The API lists these as worth repeating unchanged. Everything else needs a different request. */
const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const MAX_RESULT_BYTES = 20 * 1024 * 1024;

export interface GatewayOptions {
  apiKey: string;
  baseUrl?: string;
  /** Credits that are never spent, so the account cannot be drained. */
  reserve: number;
  startsPerMinute?: number;
  uploadsPerMinute?: number;
  /** Longest a shopper's request waits in line before being told to come back. */
  maxQueueMs?: number;
  /** Waits between retries. Documented as 1, 2, then 4 seconds. */
  backoffMs?: number[];
}

export interface StartedTryOn {
  id: string;
  queueMs: number;
  startMs: number;
}

export function sha256(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

export class ClothsyGateway {
  private readonly api: Clothsy;
  private readonly baseUrl: string;
  private readonly starts: SlotQueue;
  private readonly uploads: SlotQueue;
  private readonly imageIds = new TtlStore<Promise<string>>(IMAGE_ID_LIFE_MS, 2000);
  private readonly backoff: number[];
  private readonly credits: CreditGuard;

  constructor(private readonly options: GatewayOptions) {
    // Retries live here, not in the SDK: a 429 must also hold back everyone else in the queue.
    this.api = new Clothsy({ apiKey: options.apiKey, baseUrl: options.baseUrl, maxRetries: 0, timeoutMs: 30_000 });
    this.baseUrl = this.api.baseUrl;
    const wait = options.maxQueueMs ?? 20_000;
    this.starts = new SlotQueue(options.startsPerMinute ?? 12, 60_000, wait);
    this.uploads = new SlotQueue(options.uploadsPerMinute ?? 30, 60_000, wait);
    this.backoff = options.backoffMs ?? [1000, 2000, 4000];
    this.credits = new CreditGuard(options.reserve, () => this.retry(() => this.api.account.credits()));
  }

  /** Uploads a JPEG once and reuses its id for just under a day. Simultaneous calls share one upload. */
  uploadOnce(jpeg: Buffer): Promise<string> {
    const key = sha256(jpeg);
    const known = this.imageIds.get(key);
    if (known) return known;
    const upload = this.retry(async () => {
      await this.uploads.take();
      return this.api.images.upload(jpeg, { filename: "photo.jpg", contentType: "image/jpeg" });
    }, this.uploads).then((image) => {
      const left = Date.parse(image.expiresAt) - Date.now() - HOUR;
      if (left > 0 && left < IMAGE_ID_LIFE_MS) this.imageIds.set(key, Promise.resolve(image.id), left);
      return image.id;
    });
    this.imageIds.set(key, upload);
    upload.catch(() => this.imageIds.delete(key));
    return upload;
  }

  /**
   * Starts a try-on. Repeating a call with the same key returns the same try-on.
   * If the service no longer knows an image id, both pictures are sent again, once.
   */
  async start(input: { person: Buffer; garment: Buffer; title: string; key: string }): Promise<StartedTryOn> {
    // Side by side, since each is a separate round trip.
    const holding = this.credits.hold();
    // It may fail while the uploads are still running. The await below reports it.
    holding.catch(() => {});
    let ids: [string, string];
    try {
      ids = await Promise.all([this.uploadOnce(input.person), this.uploadOnce(input.garment)]);
    } catch (error) {
      holding.then((h) => h.release()).catch(() => {});
      throw error;
    }
    const hold = await holding;
    try {
      let started: StartedTryOn;
      try {
        started = await this.create(...ids, input.title, input.key);
      } catch (error) {
        if (!(error instanceof ClothsyError) || error.code !== "INVALID_IMAGE_ID") throw error;
        this.imageIds.delete(sha256(input.person));
        this.imageIds.delete(sha256(input.garment));
        const [p, g] = await Promise.all([this.uploadOnce(input.person), this.uploadOnce(input.garment)]);
        started = await this.create(p, g, input.title, input.key);
      }
      hold.spend();
      return started;
    } catch (error) {
      hold.release();
      throw error;
    }
  }

  private async create(personId: string, garmentId: string, title: string, key: string): Promise<StartedTryOn> {
    let queueMs = 0;
    let startMs = 0;
    const person: ImageSource = { imageId: personId };
    const garment: ImageSource = { imageId: garmentId };
    const created = await this.retry(async () => {
      queueMs += await this.starts.take();
      const t = performance.now();
      try {
        return await this.api.tryons.create({
          person,
          garment,
          title: title.slice(0, 120),
          consent: true,
          idempotencyKey: key,
        });
      } finally {
        startMs += performance.now() - t;
      }
    }, this.starts);
    return { id: created.id, queueMs: Math.round(queueMs), startMs: Math.round(startMs) };
  }

  status(id: string): Promise<TryOn> {
    return this.retry(() => this.api.tryons.retrieve(id));
  }

  /** A failed try-on gives its credit back, so the count has to be read again. */
  creditReturned(): void {
    this.credits.reset();
  }

  /** Whether another try-on could start now, without spending anything. */
  canStart(): Promise<boolean> {
    return this.credits.available();
  }

  async download(resultUrl: string): Promise<Buffer> {
    const url = new URL(resultUrl);
    if (url.protocol !== "https:" && url.origin !== new URL(this.baseUrl).origin) {
      throw new ApiError(502, "RESULT_UNAVAILABLE", "We couldn't fetch that picture.");
    }
    return fetchImage(url, MAX_RESULT_BYTES);
  }

  private async retry<T>(call: () => Promise<T>, queue?: SlotQueue): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await call();
      } catch (error) {
        const temporary =
          error instanceof ClothsyError &&
          (error.code === "CONNECTION_ERROR" || (error.status !== undefined && RETRYABLE.has(error.status)));
        if (!temporary || attempt >= this.backoff.length) throw error;
        let wait = this.backoff[attempt];
        if (error instanceof RateLimitError && error.retryAfter !== undefined) {
          wait = error.retryAfter * 1000;
          queue?.pause(wait);
          if (wait > (this.options.maxQueueMs ?? 20_000)) throw error;
        }
        await sleep(wait);
      }
    }
  }
}

interface Hold {
  spend(): void;
  release(): void;
}

/** Refuses to start when doing so would dip into the reserve, counting starts still in flight. */
class CreditGuard {
  private known: { credits: number; at: number } | null = null;
  private inFlight = 0;
  private reading: Promise<number> | null = null;

  constructor(
    private readonly reserve: number,
    private readonly read: () => Promise<number>,
  ) {}

  private async balance(): Promise<number> {
    if (this.known && Date.now() - this.known.at < 60_000) return this.known.credits;
    this.reading ??= this.read()
      .then((credits) => {
        if (!Number.isFinite(credits)) {
          throw new ApiError(502, "CREDITS_UNKNOWN", "Virtual try-on isn't available right now. Please try again later.");
        }
        this.known = { credits, at: Date.now() };
        return credits;
      })
      .finally(() => {
        this.reading = null;
      });
    return this.reading;
  }

  private allows(credits: number): boolean {
    return credits - this.inFlight - 1 >= this.reserve;
  }

  async available(): Promise<boolean> {
    return this.allows(await this.balance());
  }

  async hold(): Promise<Hold> {
    // Nothing may be awaited between this check and the count below, or two starts could share a credit.
    if (!this.allows(await this.balance())) {
      throw new ApiError(503, "CREDITS_RESERVED", "Virtual try-on has reached its limit for now. Movement ratings still work.");
    }
    this.inFlight++;
    let open = true;
    const close = (spent: boolean) => {
      if (!open) return;
      open = false;
      this.inFlight--;
      if (spent && this.known) this.known.credits--;
      // After a failure it is unclear whether a credit went, so ask again next time.
      if (!spent) this.known = null;
    };
    return { spend: () => close(true), release: () => close(false) };
  }

  reset(): void {
    this.known = null;
  }
}

export async function fetchImage(url: URL | string, maxBytes: number): Promise<Buffer> {
  const gone = () => new ApiError(502, "IMAGE_DOWNLOAD_FAILED", "We couldn't fetch that picture.");
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(15_000), cache: "no-store" });
  } catch {
    throw gone();
  }
  if (!response.ok || !response.body || Number(response.headers.get("content-length") ?? 0) > maxBytes) throw gone();
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) throw gone();
  return bytes;
}

export function clothsy(): ClothsyGateway {
  const e = env();
  if (!features(e).clothsy) {
    throw new ApiError(503, "TRYON_OFF", "Virtual try-on is switched off on this site. Movement ratings still work.");
  }
  const apiKey = e.CLOTHSY_API_KEY as string;
  const baseUrl = clothsyBaseUrl(e) ?? undefined;
  return singleton(
    `clothsy:${sha256(`${apiKey}|${baseUrl}|${e.CLOTHSY_CREDIT_RESERVE}`)}`,
    () => new ClothsyGateway({ apiKey, baseUrl, reserve: e.CLOTHSY_CREDIT_RESERVE }),
  );
}
