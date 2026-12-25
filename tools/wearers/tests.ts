import { readFileSync } from "node:fs";
import type { BodyMeasurements, GarmentKind, GarmentSize, Move, Verdict, Zone } from "@/contracts";
import { getFabric } from "@/fit/fabrics";
import { CHART_ZONES } from "@/lib/typical";

/** Folder with the people's measurements. It never leaves this machine. */
export const WEAR = process.env.WEAR_DIR ?? "wear-test";
export interface WearTest { key: string; person: string; garment: string; kind: GarmentKind; fabricId: string; size: GarmentSize; body: BodyMeasurements; felt: Partial<Record<Move, Verdict>>; wornAt: string }
export interface Prediction { at: string; inputs: string; verdicts: Record<Move, Verdict>; where: Partial<Record<Move, Zone>> }

const FELT: Record<string, Verdict> = { free: "good", snug: "snug", pulls: "tight", "too small": "fail" };
const GIRTH: Partial<Record<Zone, string>> = { bust: "g_chest", waist: "g_waist", hip: "g_hip", thigh: "g_thigh" };

export function readTests(path = `${WEAR}/tests.csv`): WearTest[] {
  const [head, ...lines] = readFileSync(path, "utf8").trim().split(/\r?\n/).map((l) => l.split(",").map((x) => x.trim()));
  return lines.map((cells, i) => {
    const row = Object.fromEntries(head.map((h, k) => [h, cells[k] ?? ""])), where = `Line ${i + 2}`;
    const number = (k: string) => { const x = Number(row[k]); if (!row[k] || !Number.isFinite(x) || x <= 0) throw new Error(`${where}: ${k} needs a number in centimetres.`); return x; };
    if (row.sex !== "f" && row.sex !== "m") throw new Error(`${where}: sex picks the dummy, f or m.`);
    if (!/^[A-Z]{1,2}$/.test(row.person)) throw new Error(`${where}: use a letter for the person, never a name.`);
    const kind = row.kind as GarmentKind;
    if (!CHART_ZONES[kind]) throw new Error(`${where}: kind is tee, shirt, trousers or dress.`);
    if (!getFabric(row.fabric)) throw new Error(`${where}: unknown fabric "${row.fabric}". See README.md.`);
    const felt: WearTest["felt"] = {};
    for (const move of ["walk", "sit", "reach", "bend", "climb"] as const) {
      const said = row[`felt_${move}`]?.toLowerCase();
      if (!said) continue;
      if (!FELT[said]) throw new Error(`${where}: felt_${move} is free, snug, pulls or too small, not "${said}".`);
      felt[move] = FELT[said];
    }
    return {
      key: `${row.person} ${row.garment} ${row.size}`, person: row.person, garment: row.garment, kind, fabricId: row.fabric, wornAt: row.worn_at, felt,
      size: { label: row.size, girths: Object.fromEntries(CHART_ZONES[kind].map((z) => [z, number(GIRTH[z]!)])) },
      body: { sex: row.sex, heightCm: number("height"), girths: { bust: number("chest"), waist: number("waist"), hip: number("hip") } },
    };
  });
}

/** What a prediction was made from. If any of it changes later, the prediction no longer counts. */
export const inputs = (t: WearTest) => JSON.stringify([t.kind, t.fabricId, t.size, t.body]);
