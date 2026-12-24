/** Route bundles can each get their own copy of a module, so shared state hangs off globalThis. */
export function singleton<T>(name: string, create: () => T): T {
  const bag = ((globalThis as Record<string, unknown>).__tryside ??= {}) as Record<string, unknown>;
  return (bag[name] ??= create()) as T;
}

export function resetSingletons(): void {
  delete (globalThis as Record<string, unknown>).__tryside;
}

/** In-memory map with expiry and a size cap. Oldest entries go first. Expired ones go within a minute, even on a quiet server. */
export class TtlStore<V> {
  private entries = new Map<string, { value: V; expires: number }>();
  private sweeper: ReturnType<typeof setTimeout> | undefined;
  constructor(
    private readonly ttlMs: number,
    private readonly max: number,
  ) {}

  get(key: string): V | undefined {
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    if (hit.expires <= Date.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return hit.value;
  }

  set(key: string, value: V, ttlMs = this.ttlMs): void {
    const now = Date.now();
    this.entries.delete(key);
    this.dropExpired(now);
    while (this.entries.size >= this.max) {
      this.entries.delete(this.entries.keys().next().value as string);
    }
    this.entries.set(key, { value, expires: now + ttlMs });
    this.sweepLater();
  }

  get size(): number {
    return this.entries.size;
  }

  private dropExpired(now: number): void {
    for (const [k, e] of this.entries) if (e.expires <= now) this.entries.delete(k);
  }

  private sweepLater(): void {
    if (this.sweeper || this.entries.size === 0) return;
    this.sweeper = setTimeout(() => {
      this.sweeper = undefined;
      this.dropExpired(Date.now());
      this.sweepLater();
    }, 60_000);
    this.sweeper.unref();
  }

  delete(key: string): void {
    this.entries.delete(key);
  }
}

export class QueueFullError extends Error {
  constructor(readonly retryAfter: number) {
    super("The queue is full.");
  }
}

/** First come, first served slots: at most `limit` in any `windowMs`. */
export class SlotQueue {
  private taken: number[] = [];
  private pausedUntil = 0;

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly maxWaitMs: number,
  ) {}

  /** Books the next free slot and waits for it. Refuses at once if the wait would be too long. */
  async take(): Promise<number> {
    const now = Date.now();
    this.taken = this.taken.filter((t) => t > now - this.windowMs);
    const blocking = this.taken[this.taken.length - this.limit];
    const at = Math.max(
      now,
      this.pausedUntil,
      blocking === undefined ? 0 : blocking + this.windowMs,
      this.taken[this.taken.length - 1] ?? 0,
    );
    const wait = at - now;
    if (wait > this.maxWaitMs) throw new QueueFullError(Math.ceil(wait / 1000));
    this.taken.push(at);
    if (wait > 0) await sleep(wait);
    return wait;
  }

  /** The API said to back off, so everyone in the queue does. */
  pause(ms: number): void {
    this.pausedUntil = Math.max(this.pausedUntil, Date.now() + ms);
  }
}

/** Sliding window per caller. Returns 0 when allowed, otherwise the seconds to wait. */
export class CallerLimit {
  private hits: TtlStore<number[]>;
  constructor(private readonly windowMs: number) {
    this.hits = new TtlStore(windowMs, 10_000);
  }

  take(caller: string, limit: number): number {
    const now = Date.now();
    const recent = (this.hits.get(caller) ?? []).filter((t) => t > now - this.windowMs);
    if (recent.length >= limit) {
      const oldest = recent[recent.length - limit] ?? now;
      return Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
    }
    recent.push(now);
    this.hits.set(caller, recent);
    return 0;
  }
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
  });
}
