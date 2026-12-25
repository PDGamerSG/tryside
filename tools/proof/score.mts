// pnpm tsx tools/proof/score.mts: scores the pictures from run.mts without any key and writes src/data/proof.json for the accuracy page.
// Give each person a folder of their own when running, then name them all here: PROOF_DIR=proof/a,proof/b.
// Every picture is measured twice: against its own product photo, and against each other garment's. A check that cannot tell them apart is worthless.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { GARMENTS } from "@/lib/catalog";
import { LIMITS, verifyTryOn } from "@/server/verify";

const DIRS = (process.env.PROOF_DIR ?? "proof").split(","), TO = process.env.PROOF_OUT ?? "src/data/proof.json";
interface Run { garment: string; sex: "f" | "m"; at: string; ok: boolean; ms?: number; rehearsal: boolean }
const runs = DIRS.flatMap((dir) => (JSON.parse(readFileSync(`${dir}/runs.json`, "utf8")) as Run[]).map((r) => ({ ...r, dir }))), done = runs.filter((r) => r.ok);
if (runs.some((r) => r.rehearsal) && !process.env.PROOF_OUT) throw new Error("These pictures come from a stand-in. They must not become the site's numbers.");
const product = (id: string) => readFileSync(`public${GARMENTS.find((g) => g.id === id)!.imageUrl}`);
const median = (x: number[]) => { const s = [...x].sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
const rows = [];
for (const r of done) {
  const person = readFileSync(`${r.dir}/person-${r.sex}.jpg`), result = readFileSync(`${r.dir}/${r.garment}.jpg`);
  const own = await verifyTryOn({ person, result, product: product(r.garment) });
  const others: number[] = [];
  for (const g of GARMENTS) if (g.id !== r.garment) { const v = await verifyTryOn({ person, result, product: product(g.id) }); if (v.colour.deltaE00 !== null) others.push(v.colour.deltaE00); }
  const mine = own.colour.deltaE00;
  rows.push({ garment: GARMENTS.find((g) => g.id === r.garment)!.title, seconds: Math.round(r.ms! / 100) / 10, colour: mine, wrong: median(others), nearest: mine === null ? null : others.every((x) => mine < x), outside: own.drift ? Math.round(own.drift.changedShare * 100) : null });
}
const times = done.map((r) => r.ms! / 1000), known = rows.filter((r) => r.colour !== null);
const one = (x: number | null) => (x === null ? null : Math.round(x * 10) / 10);
const proof = {
  date: runs.map((r) => r.at).sort().at(-1)?.slice(0, 10) ?? null, tries: runs.length, failed: runs.length - done.length,
  people: new Set(done.map((r) => `${r.dir} ${r.sex}`)).size,
  // The wait that nine in ten were at or under.
  medianSeconds: one(median(times)), p90Seconds: one([...times].sort((a, b) => a - b)[Math.ceil(times.length * 0.9) - 1] ?? null), slowestSeconds: one(times.length ? Math.max(...times) : null),
  colour: { measured: known.length, median: one(median(known.map((r) => r.colour!))), wrongMedian: one(median(known.flatMap((r) => (r.wrong === null ? [] : [r.wrong])))), matches: known.filter((r) => r.colour! <= LIMITS.matchDeltaE).length, limit: LIMITS.matchDeltaE, nearest: known.filter((r) => r.nearest).length },
  rows,
};
writeFileSync(TO, `${JSON.stringify(proof, null, 2)}\n`);
console.log(existsSync(TO) ? `${TO}: ${JSON.stringify({ ...proof, rows: rows.length })}` : "nothing written");
