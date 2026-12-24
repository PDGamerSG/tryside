import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CallerLimit, SlotQueue, TtlStore } from "./limits";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("SlotQueue", () => {
  it("never lets more than the limit through in any window, in order", async () => {
    const queue = new SlotQueue(3, 1000, 10_000);
    const passed: { n: number; at: number }[] = [];
    const t0 = Date.now();
    const all = Array.from({ length: 8 }, (_, n) => queue.take().then(() => passed.push({ n, at: Date.now() - t0 })));
    await vi.advanceTimersByTimeAsync(5000);
    await Promise.all(all);
    expect(passed.map((p) => p.n)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    for (let i = 3; i < passed.length; i++) expect(passed[i].at - passed[i - 3].at).toBeGreaterThanOrEqual(1000);
  });
});

describe("CallerLimit", () => {
  it("counts callers apart and lets them back in later", () => {
    const limit = new CallerLimit(10_000);
    expect(limit.take("a", 2)).toBe(0);
    vi.advanceTimersByTime(4000);
    expect(limit.take("a", 2)).toBe(0);
    expect(limit.take("a", 2)).toBe(6);
    expect(limit.take("b", 2)).toBe(0);
    vi.advanceTimersByTime(6001);
    expect(limit.take("a", 2)).toBe(0);
  });
});

describe("TtlStore", () => {
  it("forgets by age and by size", () => {
    const store = new TtlStore<number>(1000, 2);
    store.set("a", 1);
    store.set("b", 2);
    store.set("c", 3);
    expect(store.get("a")).toBeUndefined();
    expect(store.get("c")).toBe(3);
    vi.advanceTimersByTime(1001);
    expect(store.get("c")).toBeUndefined();
  });
});

describe("TtlStore on a quiet server", () => {
  it("lets go of expired entries without being asked", async () => {
    const store = new TtlStore<string>(90_000, 10);
    store.set("photo", "x");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(store.size).toBe(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(store.size).toBe(0);
  });
});
