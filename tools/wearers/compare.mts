// pnpm tsx tools/wearers/compare.mts: puts what people felt beside what was predicted, misses included, in src/data/worn.json.
import { readFileSync, writeFileSync } from "node:fs";
import { MOVES } from "@/contracts";
import { WEAR, inputs, readTests, type Prediction } from "./tests";

const known = JSON.parse(readFileSync(`${WEAR}/predictions.json`, "utf8")) as Record<string, Prediction>, to = process.env.WORN_OUT ?? "src/data/worn.json";
const rows = [], left: string[] = [];
for (const t of readTests()) {
  const p = known[t.key], why = !MOVES.some((m) => t.felt[m]) ? "nobody has worn it yet" : !p ? "it was never predicted" : p.inputs !== inputs(t) ? "its numbers changed after the prediction"
    : !t.wornAt || !(Date.parse(t.wornAt) > Date.parse(p.at)) ? "it was not worn after the prediction" : null;
  if (why) { left.push(`${t.key}: ${why}`); continue; }
  for (const move of MOVES) if (t.felt[move]) rows.push({ person: t.person, garment: t.garment, size: t.size.label, move, said: p.verdicts[move], felt: t.felt[move]! });
}
// Said to pull or be too small, or felt so: that is the line between buying a size and leaving it.
const bad = (v: string) => v === "tight" || v === "fail";
const worn = {
  people: new Set(rows.map((r) => r.person)).size, garments: new Set(rows.map((r) => `${r.person} ${r.garment} ${r.size}`)).size, moves: rows.length,
  same: rows.filter((r) => r.said === r.felt).length, sameSide: rows.filter((r) => bad(r.said) === bad(r.felt)).length,
  missedPull: rows.filter((r) => bad(r.felt) && !bad(r.said)).length, falseAlarm: rows.filter((r) => !bad(r.felt) && bad(r.said)).length, rows,
};
writeFileSync(to, `${JSON.stringify(worn, null, 1)}\n`);
console.log({ ...worn, rows: rows.length });
if (left.length) console.log(`Left out:\n${left.join("\n")}`);
