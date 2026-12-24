import neo4j from "neo4j-driver";
import { describe, expect, it, vi } from "vitest";
import type { BodyMeasurements } from "../contracts";
import {
  CONSTRAINTS,
  FallbackGraph,
  GET_RATING,
  type GraphStore,
  LIST_RATINGS,
  MemoryGraph,
  Neo4jGraph,
  READ_TALLIES,
  RECORD_OUTCOME,
  SAVE_RATING,
  type BodyBand,
  bodyBand,
} from "./graph";
import { fitReport } from "./testing/report";

const body: BodyMeasurements = { sex: "f", heightCm: 167.5, girths: { hip: 101.3, waist: 78.2 } };
const band = bodyBand(body, "trousers") as BodyBand;
const jean = { id: "jean", title: "Rigid jean", kind: "trousers" as const, fabricId: "rigid-denim" };
const soft = { id: "soft", title: "Stretch jean", kind: "trousers" as const, fabricId: "stretch-denim" };
const query = { bandKey: band.key, kind: "trousers" as const, fabricId: "rigid-denim" };

async function fill(store: GraphStore) {
  for (let i = 0; i < 4; i++) {
    const tight = i < 3 ? { sit: "hip" as const } : {};
    await store.recordOutcome({ reportId: `jean-${i}`, garment: jean, band, report: fitReport("jean", tight) });
    await store.recordOutcome({ reportId: `soft-${i}`, garment: soft, band, report: fitReport("soft") });
  }
}

describe("body bands", () => {
  it("keeps only ranges", () => {
    expect(band).toEqual({ key: "f|h160|hip100", sex: "f", heightFrom: 160, zone: "hip", girthFrom: 100 });
    expect(JSON.stringify(band)).not.toMatch(/167|101|78/);
    expect(bodyBand(body, "tee")).toBeNull();
  });
});

describe("MemoryGraph", () => {
  it("answers which zone and move fail, and which garment moves better", async () => {
    const store = new MemoryGraph();
    await fill(store);
    const found = await store.insights(query);
    expect(found.samples).toBe(4);
    // Only the size a body would wear counts, so the failing S does not show up.
    expect(found.trouble).toEqual([{ zone: "hip", move: "sit", failures: 3, share: 0.75 }]);
    expect(found.better.map((g) => [g.garmentId, g.score, g.failShare])).toEqual([
      ["soft", 90, 0],
      ["jean", 83, 0.15],
    ]);
  });

  it("changes nothing when the same report arrives twice", async () => {
    const store = new MemoryGraph();
    await fill(store);
    const once = await store.insights(query);
    await fill(store);
    expect(await store.insights(query)).toEqual(once);
  });

  it("stays silent about groups that are too small, and other bodies", async () => {
    const store = new MemoryGraph();
    await store.recordOutcome({ reportId: "only-one", garment: jean, band, report: fitReport("jean", { sit: "hip" }) });
    expect(await store.insights(query)).toEqual({ samples: 1, enough: false, trouble: [], better: [] });
    expect((await store.insights({ ...query, bandKey: "m|h180|hip100" })).samples).toBe(0);
  });

  it("keeps each store's ratings apart", async () => {
    const store = new MemoryGraph();
    const rating = { id: "rating-1", garment: jean, report: fitReport("jean"), savedAt: "2026-01-01T00:00:00.000Z" };
    await store.saveRating("a", rating);
    expect(await store.getRating("a", "rating-1")).toEqual(rating);
    expect(await store.getRating("b", "rating-1")).toBeNull();
    expect(await store.listRatings("b", "jean", 10)).toEqual([]);
  });
});

describe("Neo4jGraph", () => {
  const driver = (rows: Record<string, unknown>[] = []) => {
    const executeQuery = vi.fn(async (_query: string, _params?: unknown, _config?: unknown) => ({
      records: rows.map((r) => ({ toObject: () => r })),
    }));
    return { executeQuery, db: { executeQuery } as unknown as ConstructorParameters<typeof Neo4jGraph>[0] };
  };

  it("creates constraints once, then sends values only as parameters", async () => {
    const { executeQuery, db } = driver();
    const store = new Neo4jGraph(db, "shop");
    const evil = { ...jean, title: "x'}) DETACH DELETE g //" };
    await store.recordOutcome({ reportId: "r1", garment: evil, band, report: fitReport("jean", { sit: "hip" }) });
    await store.insights(query);
    const queries = executeQuery.mock.calls.map((c) => c[0]);
    expect(queries).toEqual([...CONSTRAINTS, RECORD_OUTCOME, READ_TALLIES]);
    expect(queries.join()).not.toContain("DETACH");
    const [, params, config] = executeQuery.mock.calls[CONSTRAINTS.length] as [string, { garment: unknown; outcomes: unknown[] }, unknown];
    expect(params.garment).toEqual(evil);
    expect(params.outcomes).toHaveLength(10);
    expect(config).toMatchObject({ database: "shop", routing: neo4j.routing.WRITE });
  });

  it("uses every parameter it names, and only MERGE to add nodes", () => {
    const named = (q: string) => [...new Set(q.match(/\$\w+/g))].sort();
    expect(named(RECORD_OUTCOME)).toEqual(["$band", "$garment", "$outcomes"]);
    expect(named(SAVE_RATING)).toEqual(["$garment", "$garmentJson", "$id", "$reportJson", "$savedAt", "$store"]);
    expect(named(READ_TALLIES)).toEqual(["$bandKey", "$kind"]);
    expect(named(GET_RATING)).toEqual(["$id", "$store"]);
    expect(named(LIST_RATINGS)).toEqual(["$garmentId", "$limit", "$store"]);
    for (const q of [RECORD_OUTCOME, SAVE_RATING]) expect(q.replace(/ON CREATE SET/g, "")).not.toMatch(/\bCREATE\b/);
  });

  it("gives the same answer as memory for the same tallies", async () => {
    const row = { garmentId: "jean", title: "Rigid jean", fabricId: "rigid-denim", failures: 0, scoreSum: 360, n: 4, zone: null };
    const { db } = driver([
      { ...row, move: "walk" },
      { ...row, move: "reach" },
      { ...row, move: "bend" },
      { ...row, move: "climb" },
      { ...row, move: "sit", n: 1, scoreSum: 90 },
      { ...row, move: "sit", zone: "hip", n: 3, failures: 3, scoreSum: 120 },
    ]);
    const memory = new MemoryGraph();
    await fill(memory);
    const expected = await memory.insights(query);
    const found = await new Neo4jGraph(db, "neo4j").insights(query);
    expect(found.trouble).toEqual(expected.trouble);
    expect(found.samples).toBe(expected.samples);
    expect(found.better).toEqual(expected.better.filter((g) => g.garmentId === "jean"));
  });
});

describe("FallbackGraph", () => {
  it("carries on in memory while the database is down, and tries it again later", async () => {
    let up = false;
    const main = new MemoryGraph();
    const flaky = {
      kind: "neo4j",
      insights: vi.fn(async (q) => {
        if (!up) throw new Error("no connection");
        return main.insights(q);
      }),
      recordOutcome: async () => {
        throw new Error("no connection");
      },
    } as unknown as GraphStore;
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const store = new FallbackGraph(flaky, new MemoryGraph(), 50);
    expect(store.kind).toBe("neo4j");
    await fill(store);
    expect(store.kind).toBe("memory");
    expect((await store.insights(query)).samples).toBe(4);
    expect(flaky.insights).not.toHaveBeenCalled();
    up = true;
    await new Promise((r) => setTimeout(r, 60));
    expect(store.kind).toBe("neo4j");
    expect((await store.insights(query)).samples).toBe(0);
    quiet.mockRestore();
  });
});
