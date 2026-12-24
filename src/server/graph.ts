import neo4j, { type Driver } from "neo4j-driver";
import type { BodyMeasurements, BodySex, FitReport, Garment, GarmentKind, Move, Verdict, Zone } from "../contracts";
import { env, features } from "./env";
import { singleton } from "./limits";

/**
 * A group of similar bodies, never one person: sex, a 10 cm height range and a
 * 10 cm range of the one girth that matters most for the garment.
 */
export interface BodyBand {
  key: string;
  sex: BodySex;
  heightFrom: number;
  zone: Zone;
  girthFrom: number;
}

const MAIN_ZONE: Record<GarmentKind, Zone> = { tee: "bust", shirt: "bust", trousers: "hip", dress: "hip" };

export function bodyBand(body: BodyMeasurements, kind: GarmentKind): BodyBand | null {
  const zone = MAIN_ZONE[kind];
  const girth = body.girths[zone];
  if (girth === undefined) return null;
  const heightFrom = Math.floor(body.heightCm / 10) * 10;
  const girthFrom = Math.floor(girth / 10) * 10;
  return { key: `${body.sex}|h${heightFrom}|${zone}${girthFrom}`, sex: body.sex, heightFrom, zone, girthFrom };
}

export type GarmentRef = Pick<Garment, "id" | "title" | "kind" | "fabricId">;

export interface OutcomeInput {
  /** Random id from the caller. Saving the same one again changes nothing. */
  reportId: string;
  garment: GarmentRef;
  band: BodyBand;
  report: FitReport;
}

export interface InsightQuery {
  bandKey: string;
  kind: GarmentKind;
  fabricId: string;
}

export interface Insights {
  /** Simulated bodies behind the answer. */
  samples: number;
  /** Where garments of this cut and fabric get tight, worst first. */
  trouble: { zone: Zone; move: Move; failures: number; share: number }[];
  /** Garments of the same kind that move best on these bodies, best first. */
  better: { garmentId: string; title: string; fabricId: string; score: number; failShare: number; samples: number }[];
  /** False when too few bodies were tested to say anything. */
  enough: boolean;
}

export interface SavedRating {
  id: string;
  garment: GarmentRef;
  report: FitReport;
  savedAt: string;
}

export interface GraphStore {
  readonly kind: "neo4j" | "memory";
  recordOutcome(input: OutcomeInput): Promise<void>;
  insights(query: InsightQuery): Promise<Insights>;
  saveRating(store: string, rating: SavedRating): Promise<void>;
  getRating(store: string, id: string): Promise<SavedRating | null>;
  listRatings(store: string, garmentId: string, limit: number): Promise<SavedRating[]>;
}

export const MIN_SAMPLES = 3;

interface Outcome {
  key: string;
  size: string;
  move: Move;
  zone: Zone | null;
  verdict: Verdict;
  score: number;
  peakStrain: number;
  rideUpCm: number;
  /** The size this body would wear. A size S failing on a size L body teaches nothing. */
  worn: boolean;
}

function outcomes({ reportId, garment, report }: OutcomeInput): Outcome[] {
  const best = report.recommended ?? report.sizes.reduce((a, b) => (b.score > a.score ? b : a)).size;
  return report.sizes.flatMap((s) =>
    s.moves.map((m) => ({
      key: `${garment.id}|${reportId}|${s.size}|${m.move}`,
      size: s.size,
      move: m.move,
      zone: m.tightestZone,
      verdict: m.verdict,
      score: m.score,
      peakStrain: m.peakStrain,
      rideUpCm: m.rideUpCm,
      worn: s.size === best,
    })),
  );
}

/** One line per garment, move and zone. Both stores produce it, so both answer alike. */
interface Tally {
  garmentId: string;
  title: string;
  fabricId: string;
  move: Move;
  zone: Zone | null;
  n: number;
  failures: number;
  scoreSum: number;
}

function summarise(rows: Tally[], fabricId: string): Insights {
  const byGarment = new Map<string, Tally[]>();
  for (const r of rows) byGarment.set(r.garmentId, [...(byGarment.get(r.garmentId) ?? []), r]);
  const total = (list: Tally[], key: "n" | "failures" | "scoreSum") => list.reduce((a, r) => a + r[key], 0);
  // Every tested body has one outcome per move, so the busiest move counts the bodies.
  const bodies = (list: Tally[]) => {
    const perMove = new Map<string, number>();
    for (const r of list) perMove.set(r.move, (perMove.get(r.move) ?? 0) + r.n);
    return Math.max(0, ...perMove.values());
  };

  const cut = rows.filter((r) => r.fabricId === fabricId);
  const samples = [...byGarment.values()].map((l) => bodies(l.filter((r) => r.fabricId === fabricId))).reduce((a, b) => a + b, 0);
  const enough = samples >= MIN_SAMPLES;
  const spots = new Map<string, { zone: Zone; move: Move; failures: number }>();
  for (const r of cut) {
    if (!r.zone || r.failures === 0) continue;
    const key = `${r.zone}|${r.move}`;
    const spot = spots.get(key) ?? { zone: r.zone, move: r.move, failures: 0 };
    spot.failures += r.failures;
    spots.set(key, spot);
  }
  return {
    samples,
    enough,
    trouble: enough
      ? [...spots.values()]
          .map((s) => ({ ...s, share: ratio(s.failures, total(cut.filter((r) => r.move === s.move), "n")) }))
          .sort((a, b) => b.share - a.share || b.failures - a.failures || a.move.localeCompare(b.move))
          .slice(0, 5)
      : [],
    better: [...byGarment.values()]
      .map((l) => ({
        garmentId: l[0].garmentId,
        title: l[0].title,
        fabricId: l[0].fabricId,
        score: Math.round(total(l, "scoreSum") / total(l, "n")),
        failShare: ratio(total(l, "failures"), total(l, "n")),
        samples: bodies(l),
      }))
      .filter((g) => g.samples >= MIN_SAMPLES)
      .sort((a, b) => b.score - a.score || a.failShare - b.failShare || a.garmentId.localeCompare(b.garmentId)),
  };
}

const ratio = (a: number, b: number) => (b ? Math.round((a / b) * 100) / 100 : 0);
const failed = (v: Verdict) => v === "tight" || v === "fail";

export class MemoryGraph implements GraphStore {
  readonly kind = "memory";
  private readonly outcomes = new Map<string, Outcome & { garment: GarmentRef; bandKey: string }>();
  private readonly ratings = new Map<string, SavedRating>();
  constructor(private readonly max = 50_000) {}

  async recordOutcome(input: OutcomeInput): Promise<void> {
    for (const o of outcomes(input)) {
      this.outcomes.set(o.key, { ...o, garment: input.garment, bandKey: input.band.key });
    }
    trim(this.outcomes, this.max);
  }

  async insights(query: InsightQuery): Promise<Insights> {
    const rows = new Map<string, Tally>();
    for (const o of this.outcomes.values()) {
      if (!o.worn || o.bandKey !== query.bandKey || o.garment.kind !== query.kind) continue;
      const key = `${o.garment.id}|${o.move}|${o.zone}`;
      const row = rows.get(key) ?? {
        garmentId: o.garment.id,
        title: o.garment.title,
        fabricId: o.garment.fabricId,
        move: o.move,
        zone: o.zone,
        n: 0,
        failures: 0,
        scoreSum: 0,
      };
      row.n++;
      row.failures += failed(o.verdict) ? 1 : 0;
      row.scoreSum += o.score;
      rows.set(key, row);
    }
    return summarise([...rows.values()], query.fabricId);
  }

  async saveRating(store: string, rating: SavedRating): Promise<void> {
    this.ratings.set(`${store}|${rating.id}`, rating);
    trim(this.ratings, this.max);
  }

  async getRating(store: string, id: string): Promise<SavedRating | null> {
    return this.ratings.get(`${store}|${id}`) ?? null;
  }

  async listRatings(store: string, garmentId: string, limit: number): Promise<SavedRating[]> {
    return [...this.ratings.entries()]
      .filter(([key, r]) => key.startsWith(`${store}|`) && r.garment.id === garmentId)
      .map(([, r]) => r)
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
      .slice(0, limit);
  }
}

function trim(map: Map<string, unknown>, max: number): void {
  for (const key of map.keys()) {
    if (map.size <= max) break;
    map.delete(key);
  }
}

export const CONSTRAINTS = [
  "CREATE CONSTRAINT tryside_garment IF NOT EXISTS FOR (n:Garment) REQUIRE n.id IS UNIQUE",
  "CREATE CONSTRAINT tryside_size IF NOT EXISTS FOR (n:Size) REQUIRE n.key IS UNIQUE",
  "CREATE CONSTRAINT tryside_fabric IF NOT EXISTS FOR (n:Fabric) REQUIRE n.id IS UNIQUE",
  "CREATE CONSTRAINT tryside_zone IF NOT EXISTS FOR (n:Zone) REQUIRE n.name IS UNIQUE",
  "CREATE CONSTRAINT tryside_band IF NOT EXISTS FOR (n:BodyBand) REQUIRE n.key IS UNIQUE",
  "CREATE CONSTRAINT tryside_outcome IF NOT EXISTS FOR (n:Outcome) REQUIRE n.key IS UNIQUE",
  "CREATE CONSTRAINT tryside_rating IF NOT EXISTS FOR (n:Rating) REQUIRE n.key IS UNIQUE",
];

const MERGE_GARMENT = `
MERGE (f:Fabric {id: $garment.fabricId})
MERGE (g:Garment {id: $garment.id})
SET g.title = $garment.title, g.kind = $garment.kind
MERGE (g)-[:MADE_OF]->(f)
WITH g, f
OPTIONAL MATCH (g)-[old:MADE_OF]->(other:Fabric)
WHERE other <> f
DELETE old
WITH DISTINCT g`;

export const RECORD_OUTCOME = `${MERGE_GARMENT}
MERGE (b:BodyBand {key: $band.key})
ON CREATE SET b.sex = $band.sex, b.heightFrom = $band.heightFrom, b.zone = $band.zone, b.girthFrom = $band.girthFrom
WITH g, b
UNWIND $outcomes AS o
MERGE (s:Size {key: g.id + '|' + o.size})
SET s.label = o.size
MERGE (g)-[:HAS_SIZE]->(s)
MERGE (x:Outcome {key: o.key})
SET x.move = o.move, x.verdict = o.verdict, x.score = o.score,
    x.peakStrain = o.peakStrain, x.rideUpCm = o.rideUpCm, x.worn = o.worn
MERGE (x)-[:OF_SIZE]->(s)
MERGE (x)-[:IN_BAND]->(b)
WITH x, o
OPTIONAL MATCH (x)-[stale:TIGHTEST_AT]->(z:Zone)
WHERE o.zone IS NULL OR z.name <> o.zone
DELETE stale
WITH DISTINCT x, o
WHERE o.zone IS NOT NULL
MERGE (zone:Zone {name: o.zone})
MERGE (x)-[:TIGHTEST_AT]->(zone)`;

export const READ_TALLIES = `
MATCH (:BodyBand {key: $bandKey})<-[:IN_BAND]-(x:Outcome {worn: true})-[:OF_SIZE]->(:Size)<-[:HAS_SIZE]-(g:Garment {kind: $kind})
MATCH (g)-[:MADE_OF]->(f:Fabric)
OPTIONAL MATCH (x)-[:TIGHTEST_AT]->(z:Zone)
RETURN g.id AS garmentId, g.title AS title, f.id AS fabricId, x.move AS move, z.name AS zone,
       count(x) AS n,
       sum(CASE WHEN x.verdict IN ['tight', 'fail'] THEN 1 ELSE 0 END) AS failures,
       sum(x.score) AS scoreSum`;

export const SAVE_RATING = `${MERGE_GARMENT}
MERGE (r:Rating {key: $store + '|' + $id})
SET r.id = $id, r.store = $store, r.savedAt = $savedAt, r.garment = $garmentJson, r.report = $reportJson
MERGE (r)-[:RATES]->(g)`;

export const GET_RATING = `
MATCH (r:Rating {key: $store + '|' + $id})
RETURN r.id AS id, r.savedAt AS savedAt, r.garment AS garment, r.report AS report`;

export const LIST_RATINGS = `
MATCH (g:Garment {id: $garmentId})<-[:RATES]-(r:Rating {store: $store})
RETURN r.id AS id, r.savedAt AS savedAt, r.garment AS garment, r.report AS report
ORDER BY r.savedAt DESC
LIMIT $limit`;

export class Neo4jGraph implements GraphStore {
  readonly kind = "neo4j";
  private ready: Promise<void> | null = null;

  constructor(
    private readonly driver: Pick<Driver, "executeQuery">,
    private readonly database: string,
  ) {}

  private async run(query: string, params: Record<string, unknown>, mode: "READ" | "WRITE") {
    this.ready ??= this.prepare();
    try {
      await this.ready;
    } catch (error) {
      this.ready = null;
      throw error;
    }
    const { records } = await this.driver.executeQuery(query, params, {
      database: this.database,
      routing: neo4j.routing[mode],
    });
    return records;
  }

  private async prepare(): Promise<void> {
    for (const statement of CONSTRAINTS) await this.driver.executeQuery(statement, {}, { database: this.database });
  }

  async recordOutcome(input: OutcomeInput): Promise<void> {
    await this.run(RECORD_OUTCOME, { garment: plain(input.garment), band: input.band, outcomes: outcomes(input) }, "WRITE");
  }

  async insights(query: InsightQuery): Promise<Insights> {
    const rows = await this.run(READ_TALLIES, { bandKey: query.bandKey, kind: query.kind }, "READ");
    return summarise(rows.map((r) => r.toObject() as unknown as Tally), query.fabricId);
  }

  async saveRating(store: string, rating: SavedRating): Promise<void> {
    await this.run(
      SAVE_RATING,
      {
        store,
        id: rating.id,
        savedAt: rating.savedAt,
        garment: plain(rating.garment),
        garmentJson: JSON.stringify(plain(rating.garment)),
        reportJson: JSON.stringify(rating.report),
      },
      "WRITE",
    );
  }

  async getRating(store: string, id: string): Promise<SavedRating | null> {
    const rows = await this.run(GET_RATING, { store, id }, "READ");
    return rows.length ? toRating(rows[0].toObject()) : null;
  }

  async listRatings(store: string, garmentId: string, limit: number): Promise<SavedRating[]> {
    const rows = await this.run(LIST_RATINGS, { store, garmentId, limit: neo4j.int(limit) }, "READ");
    return rows.map((r) => toRating(r.toObject()));
  }
}

const plain = ({ id, title, kind, fabricId }: GarmentRef): GarmentRef => ({ id, title, kind, fabricId });
const toRating = (r: Record<string, string>): SavedRating => ({
  id: r.id,
  savedAt: r.savedAt,
  garment: JSON.parse(r.garment),
  report: JSON.parse(r.report),
});

/** Uses the database, and carries on in memory for a minute at a time when it cannot be reached. */
export class FallbackGraph implements GraphStore {
  private downUntil = 0;
  constructor(
    private readonly main: GraphStore,
    private readonly spare: GraphStore = new MemoryGraph(),
    private readonly restMs = 60_000,
  ) {}

  get kind(): GraphStore["kind"] {
    return Date.now() < this.downUntil ? this.spare.kind : this.main.kind;
  }

  private async use<T>(call: (store: GraphStore) => Promise<T>): Promise<T> {
    if (Date.now() >= this.downUntil) {
      try {
        return await call(this.main);
      } catch (error) {
        this.downUntil = Date.now() + this.restMs;
        console.error("[graph] using memory instead:", error instanceof Error ? error.name : "unknown");
      }
    }
    return call(this.spare);
  }

  recordOutcome = (input: OutcomeInput) => this.use((s) => s.recordOutcome(input));
  insights = (query: InsightQuery) => this.use((s) => s.insights(query));
  saveRating = (store: string, rating: SavedRating) => this.use((s) => s.saveRating(store, rating));
  getRating = (store: string, id: string) => this.use((s) => s.getRating(store, id));
  listRatings = (store: string, garmentId: string, limit: number) => this.use((s) => s.listRatings(store, garmentId, limit));
}

export function graph(): GraphStore {
  const e = env();
  if (!features(e).neo4j) return singleton("graph:memory", () => new MemoryGraph());
  return singleton("graph:neo4j", () => {
    try {
      const driver = neo4j.driver(e.NEO4J_URI as string, neo4j.auth.basic(e.NEO4J_USERNAME, e.NEO4J_PASSWORD as string), {
        // Counts here are far below 2^53, and plain numbers survive JSON.
        disableLosslessIntegers: true,
        maxConnectionPoolSize: 10,
        connectionTimeout: 4000,
        connectionAcquisitionTimeout: 5000,
        maxTransactionRetryTime: 3000,
      });
      return new FallbackGraph(new Neo4jGraph(driver, e.NEO4J_DATABASE));
    } catch {
      console.error("[graph] NEO4J_URI is not a valid address, using memory");
      return new MemoryGraph();
    }
  });
}
